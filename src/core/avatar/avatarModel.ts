export const palettes = [
  ['Mist', '#c2d8dc', '#709da6', '#244553'],
  ['Clay', '#f6d9bb', '#ca8064', '#713f3c'],
  ['Pine', '#dce3c7', '#88a28c', '#24504a'],
  ['Iris', '#e2daf2', '#9487bd', '#403861'],
  ['Dusk', '#f7cabb', '#ae7685', '#45354e'],
  ['Indigo', '#819ac0', '#445e89', '#182b4b'],
  ['Honey', '#f9dfa2', '#d89646', '#704727'],
  ['Slate', '#d6d9dd', '#909aa3', '#343b48'],
  ['Lagoon', '#a6dfd8', '#359fa3', '#14475a'],
  ['Olive', '#ece5bc', '#aca76b', '#53573b']
] as const;
export const scenes = [
  ['Summit', 'M0 41L17 13L48 48H0Z', 'M0 47L34 19L60 48H0Z'],
  ['Tide', 'M0 22Q16 33 48 18V48H0Z', 'M0 37Q12 24 48 32V48H0Z'],
  ['Mesa', 'M0 17H16L20 29H48V48H0Z', 'M0 36H25L31 23H48V48H0Z'],
  ['Valley', 'M0 32Q23 7 48 29V48H0Z', 'M0 24Q24 40 48 24V48H0Z'],
  ['Dune', 'M0 31Q16 8 48 38V48H0Z', 'M0 42Q37 35 48 12V48H0Z']
] as const;
export const options = palettes.flatMap(([color], i) =>
  scenes.map(([scene], j) => ({ id: i * scenes.length + j, name: color + ' ' + scene }))
);
export type AvatarValue = number | string;

export function defaultAvatar(uid: string) {
  let hash = 2166136261;
  for (const char of uid) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % options.length;
}

export function validAvatar(value: unknown): value is AvatarValue {
  return typeof value === 'number'
    ? Number.isInteger(value) && value >= 0 && value < options.length
    : typeof value === 'string' && value.length < 128000 && /^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(value);
}

export async function resizePhoto(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 ** 2)
    throw new Error('Choose a JPG, PNG or WebP up to 10 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error();
    const side = Math.min(bitmap.width, bitmap.height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 192, 192);
    ctx.drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, 192, 192);
    const photo = canvas.toDataURL('image/jpeg', 0.86);
    if (!validAvatar(photo)) throw new Error();
    return photo;
  } finally {
    bitmap.close();
  }
}
