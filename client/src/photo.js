// A person's photo leaves the page already square (480 px at most), cut from where faces sit in a portrait.
export async function squarePhoto(file, side = 480) {
  const picture = await createImageBitmap(file).catch(() => { throw new Error("No se puede leer esa imagen."); });
  const size = Math.min(picture.width, picture.height), out = Math.min(side, size);
  const canvas = Object.assign(document.createElement("canvas"), { width: out, height: out });
  canvas.getContext("2d").drawImage(picture, (picture.width - size) / 2, (picture.height - size) * (picture.height > picture.width ? 0.25 : 0.5), size, size, 0, 0, out, out);
  return canvas.toDataURL("image/jpeg", 0.88);
}

export const photoUrl = (person) => `/api/people/${person.id}/photo?v=${encodeURIComponent(person.photo)}`;
