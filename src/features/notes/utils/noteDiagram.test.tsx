// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM server handler without .d.ts
import diagramHandler, { clearDiagramCacheForTest } from '../../../../api/diagram.js';
// @ts-expect-error ESM server helper without .d.ts
import { parseDiagramJson } from '../../../../local-notifier/diagram.mjs';
import {
  buildDrawIoMermaidUrl,
  buildLocalMermaidFromNote,
  buildMermaidLiveUrl,
  sanitizeMermaidCode
} from './noteDiagram';
import { DiagramDialog } from '../components/DiagramDialog';

const openAuthModalMock = vi.fn();
let authStatus: 'guest' | 'authenticated' = 'guest';

vi.mock('../../../core/auth/AuthContext', () => ({
  useOptionalAuth: () => ({
    status: authStatus,
    openAuthModal: openAuthModalMock
  })
}));

vi.mock('../../../core/auth/supabaseAuthAdapter', () => ({
  getValidSupabaseAccessToken: async () => 'test-jwt'
}));

function makeMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    setHeader: (k: string, v: string) => {
      headers[k.toLowerCase()] = v;
    },
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: (payload: unknown) => {
      body = payload;
      return res;
    }
  };
  return {
    res,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body as Record<string, unknown>;
    }
  };
}

describe('noteDiagram local builder & URL encoders', () => {
  it('converts headings, ordered steps, and checklist items into valid Mermaid flowchart', () => {
    const html = [
      '<h2>Launch Checklist</h2>',
      '<ol><li>Build app</li><li>Run tests</li></ol>',
      '<ul data-type="taskList">',
      '<li data-type="taskItem" data-checked="true"><p>Setup auth</p></li>',
      '<li data-type="taskItem" data-checked="false"><p>Approve deploy</p></li>',
      '</ul>'
    ].join('');

    const res = buildLocalMermaidFromNote('My Release', html);
    expect(res).not.toBeNull();
    expect(res!.mermaid).toMatch(/^flowchart TD/);
    expect(res!.mermaid).toContain('["My Release"]');
    expect(res!.mermaid).toContain('(["Launch Checklist"])');
    expect(res!.mermaid).toContain('n2 --> n3'); // ordered step chain
    expect(res!.mermaid).toContain('[x] Setup auth');
    expect(res!.mermaid).toContain('[ ] Approve deploy');

    const drawIo = buildDrawIoMermaidUrl(res!.mermaid);
    expect(drawIo).toMatch(/^https:\/\/app\.diagrams\.net\/#create=/);
    const decoded = JSON.parse(decodeURIComponent(drawIo.split('#create=')[1])) as {
      type: string;
      data: string;
    };
    expect(decoded.type).toBe('mermaid');
    expect(decoded.data).toBe(res!.mermaid);

    const liveUrl = buildMermaidLiveUrl(res!.mermaid);
    expect(liveUrl).toMatch(/^https:\/\/mermaid\.live\/edit#base64:/);
    const b64 = decodeURIComponent(liveUrl.split('#base64:')[1]);
    const livePayload = JSON.parse(atob(b64)) as { code: string };
    expect(livePayload.code).toBe(res!.mermaid);
  });

  it('sanitizes fences and strips unsafe Mermaid directives', () => {
    const raw = [
      '```mermaid',
      'flowchart TD',
      '%%{init: {"securityLevel":"loose"}}%%',
      'A[Start] --> B[End]',
      'click A href "https://evil.invalid"',
      '```'
    ].join('\n');
    const clean = sanitizeMermaidCode(raw);
    expect(clean).toBe('flowchart TD\nA[Start] --> B[End]');
    expect(sanitizeMermaidCode('not mermaid at all')).toBeNull();
  });

  it('returns null when a note has no content blocks', () => {
    expect(buildLocalMermaidFromNote('Empty', '')).toBeNull();
  });
});

describe('parseDiagramJson & /api/diagram', () => {
  afterEach(() => {
    clearDiagramCacheForTest();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('parses valid AI JSON and rejects invalid headers', () => {
    const valid = parseDiagramJson(
      JSON.stringify({
        mermaid: 'mindmap\n  root((Study))\n    Math\n    Science',
        kind: 'mindmap',
        summary: 'Organized study topics.'
      })
    );
    expect(valid?.kind).toBe('mindmap');
    expect(valid?.mermaid).toContain('mindmap');

    expect(parseDiagramJson(JSON.stringify({ mermaid: 'console.log(1)' }))).toBeNull();
  });

  it('rejects cross-site, GET, and caches valid AI diagram responses', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('OPENAI_API_KEY', '');

    const bad = makeMockRes();
    await diagramHandler({ method: 'GET', headers: {} }, bad.res);
    expect(bad.statusCode).toBe(405);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    mermaid: 'flowchart TD\n  A["Plan"] --> B["Ship"]',
                    kind: 'flowchart',
                    summary: 'Simple two-step flow.'
                  })
                }
              ]
            }
          }
        ]
      })
    );

    const first = makeMockRes();
    await diagramHandler(
      { method: 'POST', headers: {}, body: { title: 'Plan', text: 'Plan then ship' } },
      first.res
    );
    expect(first.statusCode).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const second = makeMockRes();
    await diagramHandler(
      { method: 'POST', headers: {}, body: { title: 'Plan', text: 'Plan then ship' } },
      second.res
    );
    expect(second.statusCode).toBe(200);
    expect(second.body.cached).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe('DiagramDialog UI', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    openAuthModalMock.mockClear();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('shows Sign up free link for guests and opens signup modal on click', async () => {
    authStatus = 'guest';
    const onClose = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <DiagramDialog title="Sprint" html="<ul><li>Design</li><li>Code</li></ul>" onClose={onClose} />
      );
    });

    expect(container.textContent).toContain('Open in draw.io');
    expect(container.textContent).toContain('Open in Mermaid Live');
    expect(container.textContent).toContain('Privacy Policy');

    const signUpBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Sign up free'
    );
    expect(signUpBtn).toBeTruthy();
    await act(async () => signUpBtn!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(openAuthModalMock).toHaveBeenCalledWith('signup');

    await act(async () => root.unmount());
  });

  it('shows Smart Diagram (AI) button only for signed-in users and switches to AI output', async () => {
    authStatus = 'authenticated';
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        ok: true,
        available: true,
        cached: false,
        result: {
          mermaid: 'mindmap\n  root((Ideas))\n    App\n    Growth',
          kind: 'mindmap',
          summary: 'Brainstorm map.'
        }
      })
    );

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<DiagramDialog title="Ideas" html="<p>App and growth ideas</p>" onClose={vi.fn()} />);
    });

    const aiBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Smart Diagram (AI)')
    );
    expect(aiBtn).toBeTruthy();

    await act(async () => {
      aiBtn!.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('mindmap');
    expect(container.textContent).toContain('Brainstorm map.');

    await act(async () => root.unmount());
  });
});
