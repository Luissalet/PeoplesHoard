// Choose a picture and leave it square, 480 px, from its centre; what leaves the page is only that crop.
export function pickPhoto() {
  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });
    input.oncancel = () => resolve(null);
    input.onchange = () => { const file = input.files[0]; if (!file) return resolve(null); return squarePhoto(file).then(resolve, reject); };
    input.click();
  });
}

export async function squarePhoto(blob, side = 480) {
  const picture = await createImageBitmap(blob).catch(() => { throw new Error("No se puede leer esa imagen."); });
  const size = Math.min(picture.width, picture.height), out = Math.min(side, size);
  const canvas = Object.assign(document.createElement("canvas"), { width: out, height: out });
  // faces sit in the upper part of a portrait
  canvas.getContext("2d").drawImage(picture, (picture.width - size) / 2, (picture.height - size) * (picture.height > picture.width ? 0.25 : 0.5), size, size, 0, 0, out, out);
  return canvas.toDataURL("image/jpeg", 0.88);
}
