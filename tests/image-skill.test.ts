import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";

// a temporary OnBud home with the OCR helper the launcher installs (built from source otherwise)
const home = mkdtempSync(join(tmpdir(), "onbud-home-"));
process.env.ONBUD_HOME = home;
mkdirSync(join(home, "runtime", "bin"), { recursive: true });
const real = join(homedir(), "OnBud", "runtime", "bin", "pdftext");
if (existsSync(real)) copyFileSync(real, join(home, "runtime", "bin", "pdftext"));
const { imageQuestion, imageSkill } = await import("../services/controller/image-skill.ts");
const { detectLocalSkill } = await import("../services/controller/local-skills.ts");
const { FakeAFM } = await import("./helpers.ts");

// synthetic images: a short Korean receipt (합계 23,800원, 카드 승인번호 48213097) and a page of 60 text lines
const FIX = join(dirname(new URL(import.meta.url).pathname), "fixtures", "images");
function fixture(name: string): string { const dir = mkdtempSync(join(tmpdir(), "img-")); copyFileSync(join(FIX, name), join(dir, name)); return dir; }

test("image questions: attached images go to the image skill; converting them does not; screenshots are not taken", () => {
  const img = [{ path: "shot.png" }];
  for (const p of ["이 사진에 뭐가 있어?", "What does this screenshot say?", "이 스크린샷에서 에러 메시지 뭐야?", "차트에서 가장 높은 막대는?"]) {
    assert.ok(imageQuestion(p, img), p); assert.equal(detectLocalSkill(p, img), "image_question", p);
  }
  for (const p of ["shot.png를 jpg로 바꿔줘", "Compress this image under 2MB", "이 사진들 PDF로 합쳐줘", "Resize it to 800 px"]) assert.ok(!imageQuestion(p, img), p);
  assert.ok(!imageQuestion("이게 뭐야?", [{ path: "a.png" }, { path: "notes.pdf" }]));   // not only images
  assert.ok(!imageQuestion("이게 뭐야?", []));
});

test("image skill: the image and its OCR text go together; unread numbers are flagged; the image call falling back to OCR", async () => {
  const dir = fixture("receipt.jpg");
  // image + OCR text in one request, in the language asked
  let afm = new FakeAFM(() => ({ text: "합계는 23,800원이에요." }));
  let r = await imageSkill({ afm, root: dir, prompt: "합계 얼마야?", files: [{ path: "receipt.jpg" }], ko: true });
  assert.equal(afm.calls.length, 1);
  assert.deepEqual(afm.calls[0].images, [join(dir, "receipt.jpg")]);
  assert.match(afm.calls[0].user, /23,?800/); assert.match(afm.calls[0].system, /Korean/);
  assert.equal(r.verified, true); assert.match(r.answer, /이미지와 OCR 글자/);
  // a number the OCR text does not contain is flagged (the image alone misreads small print)
  afm = new FakeAFM(() => ({ text: "The approval number is 48404157." }));   // the receipt says 48213097
  r = await imageSkill({ afm, root: dir, prompt: "What is the approval number?", files: [{ path: "receipt.jpg" }], ko: false });
  assert.equal(r.verified, false); assert.match(r.answer, /Numbers not found in the image's OCR text: 48404157/);
  // the image call fails: answered from the OCR text alone, and said so
  afm = new FakeAFM((req) => (req.images ? { failure: "guardrail" } : { text: "The total is 23,800 won." }));
  r = await imageSkill({ afm, root: dir, prompt: "What is the total?", files: [{ path: "receipt.jpg" }], ko: false });
  assert.equal(afm.calls.length, 2); assert.equal(afm.calls[1].images, undefined);
  assert.match(r.answer, /image call failed/); assert.match(r.detail, /fallback/);
});

test("image skill: a text-heavy image is answered from its OCR text only", async () => {
  const dir = fixture("page.jpg");
  const afm = new FakeAFM(() => ({ text: "It is a quarterly report." }));
  const r = await imageSkill({ afm, root: dir, prompt: "What is this page about?", files: [{ path: "page.jpg" }], ko: false });
  assert.equal(afm.calls[0].images, undefined);
  assert.match(r.detail, /^ocr,/); assert.match(r.answer, /text-heavy image/);
});
