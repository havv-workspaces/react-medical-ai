// All UI copy. A score is a "model score", never a diagnosis: i18n.test.ts scans for wording that reads like one.
import { createTranslator, readChoice, writeChoice, type Translate as SharedTranslate } from "@workspaces/shared";
import findings from "../vendor/wasm/findings.json";

export type Lang = "vi" | "en";
export const LANG_KEY = "lang";
const LANGS = ["vi", "en"] as const;

const vi = {
  "app.name": "Medical AI",
  "app.tagline": "Điểm mô hình cho phim X-quang ngực, tính ngay trên máy bạn",
  "nav.language": "Ngôn ngữ",
  "theme.toLight": "Chuyển sang giao diện sáng",
  "theme.toDark": "Chuyển sang giao diện tối",
  disclaimer: "Chỉ dùng cho nghiên cứu và học tập. Không thay thế bác sĩ.",
  local_only: "Ảnh được xử lý trên máy bạn và không được gửi đi.",
  "drop.title": "Thả phim X-quang ngực vào đây, hoặc bấm để chọn",
  "drop.hint": "PNG, JPEG hoặc WebP, ảnh xám, tối đa 30 MB.",
  "drop.active": "Thả ra để phân tích",
  "drop.another": "Chọn ảnh khác",
  "progress.download": "Đang tải mô hình… {percent}%",
  "progress.prepare": "Đang chuẩn bị ảnh…",
  "progress.infer": "Đang tính điểm…",
  retry: "Thử lại",
  "image.alt": "Phim X-quang đã chọn",
  "result.title": "Kết quả",
  "result.all": "Xem đủ 18 dấu hiệu",
  "result.less": "Thu gọn danh sách",
  "row.score": "Điểm mô hình",
  above: "cần xem lại",
  none_above: "Không có vùng nào vượt ngưỡng của mô hình. Kết quả này không loại trừ bệnh.",
  score_help: "Điểm mô hình, không phải xác suất mắc bệnh. Ngưỡng là 0,50.",
  overlay: "Vùng ảnh hưởng nhiều đến điểm của mô hình",
  "card.title": "Mô hình và giới hạn",
  "card.model": "Mô hình",
  "card.time": "Thời điểm",
  "card.backend": "Chạy trên",
  "card.licence": "Giấy phép trọng số",
  no_tb: "Mô hình này không nhận biết lao phổi.",
  not_evaluated: "Mô hình chưa được chúng tôi đánh giá độc lập.",
  "error.unsupported_type": "Chỉ nhận ảnh PNG, JPEG hoặc WebP.",
  "error.file_too_large": "Tệp lớn hơn 30 MB.",
  "error.too_many_pixels": "Ảnh lớn hơn 50 triệu điểm ảnh.",
  "error.too_small": "Ảnh quá nhỏ: cạnh ngắn phải từ 224 điểm ảnh.",
  "error.bad_aspect": "Ảnh quá dài hoặc quá hẹp so với một phim X-quang ngực.",
  "error.not_grayscale": "Ảnh có màu nên không giống phim X-quang gốc. Hãy dùng file ảnh gốc thay vì ảnh chụp màn hình bằng điện thoại.",
  "error.transparent": "Ảnh có vùng trong suốt. Hãy dùng file ảnh gốc.",
  "error.blank": "Ảnh gần như chỉ có một màu nên không có gì để tính điểm.",
  "error.corrupt": "Không đọc được ảnh: tệp bị hỏng hoặc thiếu dữ liệu.",
  "error.model_unavailable": "Không tải được mô hình. Kiểm tra mạng rồi thử lại.",
  "error.model_corrupt": "Mô hình tải về bị lỗi. Hãy thử lại.",
  "error.inference_failed": "Không tính được điểm trên thiết bị này.",
  "pwa.updated": "Đã có bản mới. Tải lại trang để dùng.",
};

export type Key = keyof typeof vi;

const en: Record<Key, string> = {
  "app.name": "Medical AI",
  "app.tagline": "Model scores for a chest X-ray, computed on your own device",
  "nav.language": "Language",
  "theme.toLight": "Switch to light theme",
  "theme.toDark": "Switch to dark theme",
  disclaimer: "For research and learning only. Not a substitute for a doctor.",
  local_only: "Your image is processed on your device and is not sent anywhere.",
  "drop.title": "Drop a chest X-ray here, or click to choose",
  "drop.hint": "PNG, JPEG or WebP, greyscale, up to 30 MB.",
  "drop.active": "Release to analyse",
  "drop.another": "Choose another image",
  "progress.download": "Downloading the model… {percent}%",
  "progress.prepare": "Preparing the image…",
  "progress.infer": "Computing scores…",
  retry: "Try again",
  "image.alt": "The chosen X-ray",
  "result.title": "Results",
  "result.all": "Show all 18 findings",
  "result.less": "Show fewer",
  "row.score": "Model score",
  above: "needs review",
  none_above: "Nothing is above the model's threshold. This does not rule out disease.",
  score_help: "Model score, not the probability of disease. The threshold is 0.50.",
  overlay: "Area that most influenced the model's score",
  "card.title": "Model and limits",
  "card.model": "Model",
  "card.time": "Time",
  "card.backend": "Ran on",
  "card.licence": "Weights licence",
  no_tb: "This model does not detect tuberculosis.",
  not_evaluated: "We have not evaluated this model independently.",
  "error.unsupported_type": "Only PNG, JPEG or WebP images are accepted.",
  "error.file_too_large": "The file is larger than 30 MB.",
  "error.too_many_pixels": "The image is larger than 50 megapixels.",
  "error.too_small": "The image is too small: its shorter side must be at least 224 pixels.",
  "error.bad_aspect": "The image is too long or too narrow to be a chest X-ray.",
  "error.not_grayscale": "The image has colour, so it does not look like an original X-ray. Use the original file instead of a phone photo.",
  "error.transparent": "The image has transparent areas. Use the original file.",
  "error.blank": "The image is almost a single colour, so there is nothing to score.",
  "error.corrupt": "The image cannot be read: the file is damaged or incomplete.",
  "error.model_unavailable": "The model could not be downloaded. Check your connection and try again.",
  "error.model_corrupt": "The downloaded model is damaged. Try again.",
  "error.inference_failed": "The scores could not be computed on this device.",
  "pwa.updated": "A new version is ready. Reload the page to use it.",
};

export const dictionaries: Record<Lang, Record<Key, string>> = { vi, en };
export type Translate = SharedTranslate<Key>;
export const makeT = createTranslator<Lang, Key>(dictionaries);

export const detectLang = (): Lang => readChoice(LANG_KEY, LANGS) ?? "vi";
export const saveLang = (lang: Lang): void => void writeChoice(LANG_KEY, lang);

/** Two decimals, cut rather than rounded: 0.4996 must not read as the 0.50 threshold. */
export function formatScore(score: number, lang: Lang): string {
  const text = (Math.floor(score * 100 + 1e-6) / 100).toFixed(2);
  return lang === "vi" ? text.replace(".", ",") : text;
}

export function findingName(id: string, lang: Lang): string {
  return findings.find((f) => f.id === id)?.[lang] ?? id;
}
