// A person's photo: one file per person under <data>/photos, its name in people.photo. It arrives as a data URL (the page
// crops it to a square first), as a local file (another app's picture) or inside a vCard. What is stored is at most 640 px
// on its long side when ffmpeg is there and reads it; without it the original is kept (a drawing in SVG, on most Windows builds).
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db, dataDir, now } from "./db.js";

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const EXTENSION = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/svg": "svg" };
export const PHOTO_TYPES = Object.keys(EXTENSION);
const MAX_BYTES = 25e6;
const SIDE = 640;

const folder = () => path.join(dataDir(), "photos");

/** "image/jpeg", "image/png", "image/webp" or "image/svg" by the first bytes; "" for anything else. */
export function imageType(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes.length > 8 && bytes.readUInt32BE(0) === 0x89504e47) return "image/png";
  if (bytes.length > 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (/^\uFEFF?\s*(<\?xml[^>]*>\s*)?((<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)\s*)*<svg[\s>]/i.test(bytes.toString("utf8", 0, 4096))) return "image/svg";
  return "";
}

/** { path, type } of the stored photo, or null. */
export function photoFile(personId) {
  const name = db().prepare("SELECT photo FROM people WHERE id = ?").get(personId)?.photo;
  if (!name) return null;
  const full = path.join(folder(), path.basename(name));
  if (!fs.existsSync(full)) return null;
  const type = PHOTO_TYPES.find((t) => name.endsWith(`.${EXTENSION[t]}`)) || "image/jpeg";
  return { path: full, type };
}

function drop(name) { if (name) fs.rmSync(path.join(folder(), path.basename(name)), { force: true }); }

/** Store bytes that already are a photo; the previous one goes. */
export function storePhoto(personId, bytes) {
  const row = db().prepare("SELECT photo FROM people WHERE id = ?").get(personId);
  if (!row) fail("La persona no existe.", 404);
  const type = imageType(bytes);
  if (!type) fail("La foto tiene que ser JPEG, PNG, WebP o SVG.");
  if (bytes.length > MAX_BYTES) fail("La foto pesa demasiado (máximo 25 MB).");
  fs.mkdirSync(folder(), { recursive: true });
  const name = `${personId}-${crypto.createHash("sha1").update(bytes).digest("hex").slice(0, 10)}.${EXTENSION[type]}`;
  fs.writeFileSync(path.join(folder(), name), bytes);
  db().prepare("UPDATE people SET photo = ?, updated_at = ? WHERE id = ?").run(name, now(), personId);
  if (row.photo !== name) drop(row.photo);
  return { photo: name, type, bytes: bytes.length };
}

/** The same picture, at most 640 px, as JPEG; null without ffmpeg or when it cannot read it. */
const smaller = (file) => new Promise((resolve) => {
  execFile(process.env.FFMPEG_PATH || "ffmpeg", ["-v", "error", "-i", file, "-frames:v", "1",
    "-vf", `scale='min(${SIDE},iw)':'min(${SIDE},ih)':force_original_aspect_ratio=decrease`, "-q:v", "3", "-f", "mjpeg", "-"],
  { encoding: "buffer", maxBuffer: 32e6, timeout: 30000, windowsHide: true }, (error, out) => resolve(error || !out?.length ? null : out));
});

export async function setPhotoFromFile(personId, file) {
  const info = fs.statSync(String(file), { throwIfNoEntry: false });
  if (!info?.isFile()) fail("No encuentro ese archivo de imagen.");
  if (info.size > 80e6) fail("La imagen pesa demasiado (máximo 80 MB).");
  return storePhoto(personId, (await smaller(String(file))) || fs.readFileSync(String(file)));
}

export function setPhotoFromData(personId, dataUrl) {
  const m = /^data:image\/[a-z+.-]+;base64,(.+)$/s.exec(String(dataUrl || ""));
  if (!m) fail("La foto no se ha recibido bien.");
  return storePhoto(personId, Buffer.from(m[1], "base64"));
}

export function clearPhoto(personId) {
  const name = db().prepare("SELECT photo FROM people WHERE id = ?").get(personId)?.photo;
  if (!name) return false;
  db().prepare("UPDATE people SET photo = '', updated_at = ? WHERE id = ?").run(now(), personId);
  drop(name);
  return true;
}

/** Before a person's row goes: its file, or hand it to the one that stays. */
export function movePhoto(fromId, toId = null) {
  const from = db().prepare("SELECT photo FROM people WHERE id = ?").get(fromId)?.photo;
  if (!from) return;
  const kept = toId ? db().prepare("SELECT photo FROM people WHERE id = ?").get(toId) : null;
  if (kept && !kept.photo) db().prepare("UPDATE people SET photo = ? WHERE id = ?").run(from, toId);
  else drop(from);
}

/** What a browser calls the type of a photo. */
export const mimeOf = (type) => (type === "image/svg" ? "image/svg+xml" : type);

export const photoData = (personId) => {
  const photo = photoFile(personId);
  return photo ? `data:${mimeOf(photo.type)};base64,${fs.readFileSync(photo.path).toString("base64")}` : "";
};
