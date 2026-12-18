// Questions about images (2026-12-18): the on-device model sees the image (macOS 27 vision through apfel ≥ 1.15)
// together with the text Vision OCR read from it.
//
// Measured on 27 questions (synthetic receipts, invoices, notices, tables, a chart, shapes, a dialog; 10 macOS
// sample photos; small-print logs and terms), apfel 1.20, macOS 27.3:
//   OCR text only (OnBud before)   13/27  every chart, shape, colour and photo question failed
//   image only                     21/27  small or dense text unreadable at 1024 px; it made numbers up
//   image + OCR text               26/27  the one miss: a lotus called "a flower" (all three missed it)
// So the image and its OCR text go together. Exceptions:
//   - a lot of text (OCR over ~3,500 characters, e.g. a scanned page): OCR text only; the image adds tokens to the
//     8K context and nothing readable
//   - the image call fails (guardrail, context, model): answered from the OCR text, said so
//   - numbers in the answer (3+ digits) that OCR did not read are flagged: the image alone misreads numbers
// The image never leaves the Mac (apfel runs on device); the original file is never changed (a scaled copy is sent).
import { basename } from "node:path";
import type { AFMProvider } from "../afm-adapter/provider.ts";
import { readDocument } from "../context-builder/documents.ts";

export const IMAGE_FILE = /\.(png|jpe?g|heic|heif|gif|tiff?|bmp|webp)$/i;
const MAX_IMAGES = 4;
const LONG_TEXT = 3500;

/** Every attached file is an image (one to four), and the request does not ask to convert, resize or merge them. */
export function imageQuestion(prompt: string, files: { path: string }[]): boolean {
  if (!files.length || files.length > MAX_IMAGES || !files.every((f) => IMAGE_FILE.test(f.path))) return false;
  const ask = prompt.split(/\n\n(Files|Text \()/)[0];
  return !/(변환|바꿔\s?줘|convert|resize|크기\s?(줄|바꿔|조절)|줄여|합쳐|합치|병합|\bmerge\b|\bcombine\b|압축|\bzip\b|compress|\b(turn|make|save|export)\b.{1,40}\b(into|as)\b|(으)?로\s?(만들어|저장)|\bpdf\b.{0,10}(로|으로|만들)|용량)/i.test(ask);
}

const T = (ko: boolean, k: string, e: string) => (ko ? k : e);

export interface ImageAnswer { answer: string; verified: boolean; detail: string }

export async function imageSkill(c: { afm: AFMProvider; root: string; prompt: string; files: { path: string }[]; ko: boolean; timeoutMs?: number }): Promise<ImageAnswer> {
  const ask = c.prompt.split(/\n\n(Files|Text \()/)[0].trim();
  const imgs = c.files.filter((f) => IMAGE_FILE.test(f.path)).slice(0, MAX_IMAGES);
  const docs = await Promise.all(imgs.map((f) => readDocument(c.root, f.path, { maxChars: 6000 })));
  const blocked = docs.find((d) => d.error?.startsWith("blocked"));
  if (blocked) return { verified: false, detail: "blocked", answer: T(c.ko, `\`${blocked.path}\`은(는) 보안상 읽지 않는 파일이에요.`, `\`${blocked.path}\` is not read for security.`) };
  const missing = docs.find((d) => d.error === "not_found");
  if (missing) return { verified: false, detail: "not_found", answer: T(c.ko, `\`${missing.path}\` 파일을 찾지 못했어요.`, `\`${missing.path}\` was not found.`) };
  const ocrChars = docs.reduce((n, d) => n + d.text.trim().length, 0);
  const textOnly = ocrChars > LONG_TEXT || docs.some((d) => d.truncated);
  const block = (withImage: boolean) => docs.map((d, i) => {
    const name = basename(d.path);
    const t = d.text.trim();
    return `${docs.length > 1 ? `Image ${i + 1} (${name})` : `Image (${name})`}: ${t ? `text read by OCR (exact characters):\n${t}` : withImage ? "OCR found no text." : "OCR found no text in it."}`;
  }).join("\n\n");
  const system = [
    `You answer a question about the attached image(s), briefly and accurately. Answer in ${c.ko ? "Korean (한국어)" : "English"}, even when the text in the image is in another language; keep names, codes and numbers exactly as written.`,
    "The OCR text is the exact text in the image: use it for any words, names and numbers. Use the image for what OCR cannot give: objects, colours, shapes, layout, charts and which text belongs together.",
    "If something is not visible or not readable, say so. Never invent text or numbers.",
  ].join("\n");
  const run = (withImage: boolean) => c.afm.generate({ system, user: `${block(withImage)}\n\nQuestion: ${ask}`, images: withImage ? imgs.map((f) => resolvePath(c.root, f.path)) : undefined, maxTokens: 400, timeoutMs: c.timeoutMs });

  let mode: "image+ocr" | "ocr" = textOnly ? "ocr" : "image+ocr";
  if (mode === "ocr" && !ocrChars) mode = "image+ocr";
  let r = await run(mode === "image+ocr");
  let fell = false;
  if (!r.ok && mode === "image+ocr" && ocrChars) { r = await run(false); mode = "ocr"; fell = true; }
  if (!r.ok || !r.text?.trim()) return { verified: false, detail: `failed ${r.failure ?? "empty"}`, answer: T(c.ko, "이미지를 읽고 답하지 못했어요. 다시 시도하거나, 궁금한 부분을 구체적으로 물어봐 주세요.", "I could not answer from the image. Try again, or ask about a specific part.") };

  // numbers the answer gives that the OCR text does not contain (the image alone misreads small print)
  const ocrDigits = docs.map((d) => d.text).join("\n").replace(/[,\s]/g, "");
  const unread = ocrChars ? [...new Set([...r.text.matchAll(/\d[\d,.:-]{2,}\d/g)].map((m) => m[0]).filter((n) => !ocrDigits.includes(n.replace(/,/g, ""))))] : [];
  const how = mode === "ocr"
    ? (fell ? T(c.ko, "이미지 분석이 실패해 OCR 글자로만 답했어요", "the image call failed, so this is from the OCR text only") : T(c.ko, `글자가 많은 이미지라 OCR 글자(${ocrChars}자)로 답했어요`, `text-heavy image: answered from the OCR text (${ocrChars} characters)`))
    : T(c.ko, `이미지와 OCR 글자(${ocrChars}자)를 함께 봤어요`, `looked at the image and its OCR text (${ocrChars} characters)`);
  const warn = unread.length ? "\n\n" + T(c.ko, `⚠ 이미지 글자(OCR)에서 확인되지 않은 숫자가 있어요: ${unread.join(", ")}. 원본을 확인해 주세요.`, `⚠ Numbers not found in the image's OCR text: ${unread.join(", ")}. Please check the original.`) : "";
  return { verified: !unread.length, detail: `${mode}${fell ? " (fallback)" : ""}, ${imgs.length} image(s), ocr ${ocrChars}${unread.length ? `, unread numbers ${unread.length}` : ""}`,
    answer: r.text.trim() + warn + `\n\n_${how}._` };
}

function resolvePath(root: string, p: string): string { return p.startsWith("/") ? p : `${root.replace(/\/$/, "")}/${p}`; }
