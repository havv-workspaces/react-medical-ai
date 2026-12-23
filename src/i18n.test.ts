import { describe, expect, it } from "vitest";
import findings from "../vendor/wasm/findings.json";
import { CXR_ERROR_CODES } from "./cxr/types";
import { dictionaries, findingName, formatScore, makeT } from "./i18n";

const FIXED = {
  disclaimer: ["Chỉ dùng cho nghiên cứu và học tập. Không thay thế bác sĩ.", "For research and learning only. Not a substitute for a doctor."],
  above: ["cần xem lại", "needs review"],
  none_above: ["Không có vùng nào vượt ngưỡng của mô hình. Kết quả này không loại trừ bệnh.", "Nothing is above the model's threshold. This does not rule out disease."],
  score_help: ["Điểm mô hình, không phải xác suất mắc bệnh. Ngưỡng là 0,50.", "Model score, not the probability of disease. The threshold is 0.50."],
  overlay: ["Vùng ảnh hưởng nhiều đến điểm của mô hình", "Area that most influenced the model's score"],
  no_tb: ["Mô hình này không nhận biết lao phổi.", "This model does not detect tuberculosis."],
  not_evaluated: ["Mô hình chưa được chúng tôi đánh giá độc lập.", "We have not evaluated this model independently."],
  "error.not_grayscale": [
    "Ảnh có màu nên không giống phim X-quang gốc. Hãy dùng file ảnh gốc thay vì ảnh chụp màn hình bằng điện thoại.",
    "The image has colour, so it does not look like an original X-ray. Use the original file instead of a phone photo.",
  ],
  local_only: ["Ảnh được xử lý trên máy bạn và không được gửi đi.", "Your image is processed on your device and is not sent anywhere."],
  "film.ask": ["Đây có phải phim ngực thẳng, đúng chiều và không bị lật?", "Is this a frontal chest film, upright and not mirrored?"],
  "film.yes": ["Đúng, tính điểm", "Yes, compute scores"],
  "film.no": ["Không, chọn phim khác", "No, choose another film"],
  "film.auto": [
    "Độ sáng ghi trong tệp không dùng được nên trang tự chỉnh. Điểm có thể khác bản ảnh do bệnh viện xuất.",
    "The brightness stored in the file was not usable, so it was set automatically. Scores may differ from the hospital's exported image.",
  ],
  "film.printed": ["Nếu trên phim có in tên, phần đó cũng chỉ nằm trên máy bạn.", "If a name is printed on the film, it also stays on your device."],
} as const;

describe("copy", () => {
  it("fixed copy is word for word", () => {
    for (const [key, [vi, en]] of Object.entries(FIXED)) {
      expect(makeT("vi")(key as keyof typeof FIXED)).toBe(vi);
      expect(makeT("en")(key as keyof typeof FIXED)).toBe(en);
    }
  });

  it("every CxrErrorCode has text in both languages", () => {
    for (const code of CXR_ERROR_CODES) {
      for (const lang of ["vi", "en"] as const) {
        const text = makeT(lang)(`error.${code}`);
        expect(text, `${lang} ${code}`).not.toBe(`error.${code}`);
        expect(text.length).toBeGreaterThan(10);
      }
    }
  });

  it("Mun has a line in both languages for everything he shows except walking", () => {
    const states = ["wait", "listen", "ready", "think", "oops", "stuck", "sleep", "pet", "meow", "heart", "temp", "wash", "write", "torch", "nod", "sad"] as const;
    for (const state of states) {
      for (const lang of ["vi", "en"] as const) expect(makeT(lang)(`mun.${state}`), `${lang} ${state}`).not.toBe(`mun.${state}`);
    }
  });

  it("forbidden_words", () => {
    const all = [...Object.values(dictionaries.vi), ...Object.values(dictionaries.en), ...findings.flatMap((f) => [f.vi, f.en])];
    for (const text of all) {
      for (const word of ["bình thường", "không có bệnh", "bạn bị", "normal", "you have"]) {
        expect(text.toLowerCase(), text).not.toContain(word);
      }
    }
  });

  it("score 0.724 shows 0,72 in Vietnamese and 0.72 in English", () => {
    expect(formatScore(0.724, "vi")).toBe("0,72");
    expect(formatScore(0.724, "en")).toBe("0.72");
  });

  it("never rounds a score up to the threshold", () => {
    expect(formatScore(0.4996, "vi")).toBe("0,49");
    expect(formatScore(0.5, "vi")).toBe("0,50");
    expect(formatScore(0.29, "en")).toBe("0.29");
    expect(formatScore(1, "en")).toBe("1.00");
  });

  it("names every finding in both languages", () => {
    expect(findingName("cardiomegaly", "vi")).toBe("Bóng tim to");
    expect(findingName("cardiomegaly", "en")).toBe("Cardiomegaly");
    expect(findingName("something-new", "vi")).toBe("something-new");
  });
});
