import { Upload } from 'lucide-react';
import { ExportChoices } from '../../../core/export/ExportChoices';
import { FindBox } from '../../../core/ui/FindBox';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { PageHeader } from '../../../core/ui/PageHeader';

interface NotesHeaderProps {
  /** How many notes the list shows now. */
  count: number;
  canSearch: boolean;
  query: string;
  onQuery: (query: string) => void;
  canDownload: boolean;
  onImport: () => void;
}

/** The top line of the list: the title, how many notes there are, finding one, and the menu of the page. */
export function NotesHeader({ count, canSearch, query, onQuery, canDownload, onImport }: NotesHeaderProps) {
  return (
    <PageHeader title="Notes">
      {count > 0 && (
        <span className="note-count">
          {count} {count === 1 ? 'note' : 'notes'}
        </span>
      )}
      {canSearch && <FindBox value={query} onChange={onQuery} label="Search notes" />}
      <MoreMenu label="More">
        {(close) => (
          <>
            <button
              type="button"
              className="menu-item notes-library-import-btn"
              onClick={() => {
                close();
                onImport();
              }}
            >
              <Upload size={16} aria-hidden="true" />
              <span>Import a document</span>
            </button>
            {canDownload && (
              <>
                <div className="menu-line" />
                <ExportChoices label="Download all notes" scope="notes-all" onDone={close} />
              </>
            )}
          </>
        )}
      </MoreMenu>
    </PageHeader>
  );
}
