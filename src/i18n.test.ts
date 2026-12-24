import { describe, expect, it } from "vitest";
import findings from "../vendor/wasm/findings.json";
import { CT_ERROR_CODES } from "./ct/types";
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
  "mode.label": ["Loại ảnh", "Kind of image"],
  "mode.xray": ["X-quang ngực", "Chest X-ray"],
  "mode.ct": ["CT, MRI", "CT, MRI"],
  "app.tagline_ct": ["Xem CT và MRI theo ba mặt cắt và 3D, ngay trên máy bạn", "View CT and MRI in three planes and 3D, on your own device"],
  "ct.no_ai": ["Phần này để xem ảnh và không đưa ra nhận định. AI chỉ khoanh thuỳ phổi và dựng cây phế quản trên CT ngực khi bạn bấm.", "This part shows images and reads nothing into them. The only AI outlines lung lobes and draws the airway tree on a chest CT, when you ask."],
  "ct.drop": ["Thả thư mục DICOM, tệp ZIP hoặc NIfTI vào đây", "Drop a DICOM folder, a ZIP or a NIfTI file here"],
  "ct.hint": ["Tối đa 1.000 lát và 600 MB. Tệp không rời máy bạn.", "Up to 1,000 slices and 600 MB. Files stay on your device."],
  "ct.folder": ["Chọn thư mục", "Choose a folder"],
  "ct.file": ["Chọn tệp", "Choose a file"],
  "ct.phone": ["Mở trên máy tính để xem tệp của bạn. Trên điện thoại chỉ có CT mẫu.", "Open this on a computer to view your own files. On a phone there are only sample CTs."],
  "ct.samples": ["CT mẫu", "Sample CTs"],
  "ct.sample.ct-s1100": ["Ngực, lát 1,5 mm", "Chest, 1.5 mm slices"],
  "ct.sample.ct-lidc-0001": ["Ngực, có nốt phổi", "Chest, with a lung nodule"],
  "ct.modified": ["Đã chỉnh sửa: đổi định dạng, có thể giảm độ phân giải.", "Modified: converted, resolution may be reduced."],
  "ct.step.download": ["Đang tải CT mẫu…", "Downloading the sample…"],
  "ct.step.unzip": ["Đang giải nén…", "Unpacking…"],
  "ct.step.list": ["Đang tìm các chuỗi ảnh…", "Looking for series…"],
  "ct.step.convert": ["Đang đọc các lát…", "Reading the slices…"],
  "ct.step.prepare": ["Đang dựng khối…", "Building the volume…"],
  "ct.cancel": ["Huỷ", "Cancel"],
  "ct.another": ["Mở ảnh khác", "Open another scan"],
  "ct.choose": ["Có nhiều chuỗi ảnh. Bạn muốn xem chuỗi nào?", "There are several series. Which one do you want to see?"],
  "ct.series": ["{kind}, {images} ảnh, {columns} x {rows}", "{kind}, {images} images, {columns} x {rows}"],
  "ct.view.label": ["Mặt cắt", "View"],
  "ct.view.all": ["Cả bốn", "All four"],
  "ct.view.axial": ["Ngang", "Axial"],
  "ct.view.coronal": ["Trước sau", "Coronal"],
  "ct.view.sagittal": ["Bên", "Sagittal"],
  "ct.view.solid": ["3D", "3D"],
  "ct.slice": ["{plane}: lát", "{plane}: slice"],
  "ct.window": ["Độ sáng", "Brightness"],
  "ct.window.lung": ["Phổi", "Lung"],
  "ct.window.soft": ["Mô mềm", "Soft tissue"],
  "ct.window.bone": ["Xương", "Bone"],
  "ct.level": ["Mức sáng", "Level"],
  "ct.width": ["Độ rộng", "Width"],
  "ct.look": ["Kiểu 3D", "3D look"],
  "ct.look.lung": ["Phổi", "Lung"],
  "ct.look.bone": ["Xương", "Bone"],
  "ct.look.surface": ["Bề mặt", "Surface"],
  "ct.turn": ["Xoay", "Turn"],
  "ct.cut": ["Cắt từ phía trước", "Cut from the front"],
  "ct.sides": ["Bên phải của người bệnh nằm ở bên trái ảnh.", "The patient's right is on the left of the picture."],
  "ct.notice.reduced": ["Đã giảm từ {from} xuống {to} điểm ảnh để vừa bộ nhớ. Chi tiết nhỏ có thể mất.", "Reduced from {from} to {to} voxels to fit in memory. Small details may be lost."],
  "ct.notice.first_frame": ["Tệp có nhiều khối theo thời gian; đây là khối đầu tiên.", "The file holds several volumes; this is the first."],
  "ct.notice.no_orientation": ["Tệp không ghi hướng. Trái và phải có thể sai.", "The file does not state its orientation. Left and right may be wrong."],
  "ct.notice.incomplete": ["Có thể thiếu lát hoặc khoảng cách lát không đều. Hình khối có thể sai.", "Slices may be missing or unevenly spaced. The shape may be wrong."],
  "ct.lost": ["Trình duyệt đã đóng khung 3D.", "The browser closed the 3D view."],
  "ct.redraw": ["Vẽ lại", "Draw again"],
  "mun.wait_ct": ["Meo, bạn mở CT mẫu xem thử nhé.", "Meow, try one of the sample CTs."],
  "ct.open_ct": ["Mở phần CT, MRI", "Open CT, MRI"],
  "error.ct_no_images": ["Không tìm thấy ảnh DICOM hoặc NIfTI đọc được.", "No readable DICOM or NIfTI images were found."],
  "error.ct_xray": ["Đây là phim X-quang. Hãy chuyển sang mục X-quang ngực.", "This is an X-ray. Switch to the chest X-ray section."],
  "error.ct_not_ct_mr": ["Chỉ xem được CT và MRI.", "Only CT and MRI can be viewed."],
  "error.ct_few_slices": ["Chuỗi này có dưới 8 lát nên không dựng được khối.", "This series has fewer than 8 slices, too few for a volume."],
  "error.ct_many_slices": ["Chuỗi này có hơn 1.000 lát.", "This series has more than 1,000 slices."],
  "error.ct_too_large": ["Dữ liệu quá lớn: tối đa 600 MB mỗi chuỗi, 1 GB mỗi tệp ZIP.", "Too large: up to 600 MB per series and 1 GB per ZIP."],
  "error.ct_many_files": ["Có hơn 5.000 tệp. Hãy chọn thư mục của một lần chụp.", "More than 5,000 files. Choose the folder of one scan."],
  "error.ct_many_nifti": ["Có nhiều tệp NIfTI. Hãy chọn một tệp.", "There are several NIfTI files. Choose one."],
  "error.ct_zip_locked": ["Tệp ZIP có mật khẩu. Hãy giải nén rồi chọn thư mục.", "The ZIP has a password. Unpack it, then choose the folder."],
  "error.ct_colour": ["Đây là ảnh màu, không phải CT hoặc MRI gốc.", "This is a colour image, not an original CT or MRI."],
  "error.ct_corrupt": ["Không đọc được: tệp bị hỏng hoặc thiếu dữ liệu.", "It cannot be read: the file is damaged or incomplete."],
  "error.ct_memory": ["Máy không đủ bộ nhớ cho ảnh này.", "There is not enough memory for this scan."],
  "error.ct_no_webgl": ["Trình duyệt này không có WebGL 2 nên không vẽ được.", "This browser has no WebGL 2, so it cannot draw the scan."],
  "error.ct_viewer_unavailable": ["Không tải được khung xem. Kiểm tra mạng rồi thử lại.", "The viewer could not be downloaded. Check your connection and try again."],
  "error.ct_reader_unavailable": ["Không tải được bộ đọc DICOM. Kiểm tra mạng rồi thử lại.", "The DICOM reader could not be downloaded. Check your connection and try again."],
  "error.ct_sample_unavailable": ["Không tải được CT mẫu. Kiểm tra mạng rồi thử lại.", "The sample could not be downloaded. Check your connection and try again."],
  "ct.stage": ["Khung xem CT, MRI", "CT and MRI viewer"],
  "ct.drop_active": ["Thả ra để mở", "Release to open"],
  "ct.loading": ["Đang mở khung xem…", "Opening the viewer…"],
} as const;

describe("copy", () => {
  it("fixed copy is word for word", () => {
    for (const [key, [vi, en]] of Object.entries(FIXED)) {
      expect(makeT("vi")(key as keyof typeof FIXED)).toBe(vi);
      expect(makeT("en")(key as keyof typeof FIXED)).toBe(en);
    }
  });

  it("every error code has text in both languages", () => {
    for (const code of [...CXR_ERROR_CODES, ...CT_ERROR_CODES]) {
      for (const lang of ["vi", "en"] as const) {
        const text = makeT(lang)(`error.${code}`);
        expect(text, `${lang} ${code}`).not.toBe(`error.${code}`);
        expect(text.length).toBeGreaterThan(10);
      }
    }
  });

  it("Mun has a line in both languages for everything he shows except walking", () => {
    const states = ["wait", "wait_ct", "listen", "ready", "think", "oops", "stuck", "sleep", "pet", "meow", "heart", "temp", "wash", "write", "torch", "nod", "sad"] as const;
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
