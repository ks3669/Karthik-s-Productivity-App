/** One table of numbers of a model. `shape` says how the flat row of values is to be read. */
export interface Tensor {
  shape: number[];
  values: Float32Array;
}

/**
 * Reads the file of a model. The lab writes it (`app_export.py`), and it looks like this:
 *  - 4 bytes: the letters 'PHW1',
 *  - 4 bytes: how long the header is, lowest byte first,
 *  - the header in JSON: name, shape and scale of each tensor,
 *  - then one byte from -127 to 127 for each weight, tensor after tensor. The weight is this byte times the scale.
 */
export function readWeights(file: ArrayBuffer): Map<string, Tensor> {
  const words = new TextDecoder();
  if (words.decode(file.slice(0, 4)) !== 'PHW1') throw new Error('This is no file of a model');
  const start = 8 + new DataView(file).getUint32(4, true);
  const header = JSON.parse(words.decode(file.slice(8, start))) as {
    tensors: Array<{ name: string; shape: number[]; scale: number }>;
  };
  const bytes = new Int8Array(file, start);
  const tensors = new Map<string, Tensor>();
  let at = 0;
  for (const { name, shape, scale } of header.tensors) {
    const size = shape.reduce((all, one) => all * one, 1);
    if (at + size > bytes.length) throw new Error('The file of a model is too short');
    tensors.set(name, { shape, values: Float32Array.from(bytes.subarray(at, at + size), (byte) => byte * scale) });
    at += size;
  }
  return tensors;
}

export function tensor(weights: Map<string, Tensor>, name: string): Tensor {
  const found = weights.get(name);
  if (!found) throw new Error(`The model has no ${name}`);
  return found;
}
