export const TOPIC_ORDER = [
  "Từ nối",
  "Cá nhân & Gia đình",
  "Giao tiếp & Xã hội",
  "Đời sống hàng ngày",
  "Ẩm thực",
  "Mua sắm",
  "Nhà cửa & Môi trường",
  "Du lịch & Giao thông",
  "Giáo dục & Học tập",
  "Công việc",
  "Giải trí & Thể thao",
  "Sức khỏe & Y tế",
  "Tính chất & Chung",
];

const SYNONYM_GROUPS: string[][] = [
  ["開心", "高興", "快樂", "愉快", "幸福", "輕鬆"],
  ["傷心", "難過", "生氣", "煩", "無聊", "害怕", "可怕", "擔心", "緊張", "害羞"],
  ["喜歡", "愛", "關心", "想", "希望", "想要", "需要", "需", "須", "必須"],
  ["看", "看見", "看書", "看病", "看電影", "看起來", "看法", "參觀", "觀察"],
  ["說", "說話", "講", "談", "聊", "聊天", "告訴", "回答", "問", "請問", "討論", "建議", "意見"],
  ["聽", "聽說", "聽見", "音樂", "樂器", "歌", "唱歌"],
  ["買", "賣", "購物", "逛", "逛街", "花錢", "刷卡", "打折", "小費", "零錢", "零用錢", "便宜", "貴"],
  ["吃", "喝", "飲食", "早飯", "早餐", "午飯", "午餐", "晚飯", "晚餐", "點菜", "請客", "嚐", "嘗", "餓", "飽", "渴"],
  ["冷", "熱", "暖和", "涼", "涼快", "乾", "濕", "晴天", "下雨", "刮風", "颱風", "天氣", "氣候", "季節"],
  ["大", "小", "長", "短", "高", "矮", "胖", "瘦", "厚", "薄", "深", "淺", "遠", "近", "寬", "窄", "輕", "重"],
  ["快", "慢", "早", "晚", "早點", "趕快", "立刻", "馬上", "剛才", "不久", "遲到"],
  ["好", "壞", "棒", "不錯", "還好", "正好", "剛好", "合適", "適合", "滿意", "放心"],
  ["漂亮", "美麗", "帥", "可愛", "聰明", "笨", "認真", "用功", "客氣", "禮貌"],
  ["走", "走路", "散步", "跑", "慢跑", "爬", "飛", "游", "游泳", "去", "來", "回", "到", "離開", "出發", "停", "動"],
  ["坐", "搭", "騎", "開", "開車", "巴士", "公車", "計程車", "捷運", "地鐵", "火車", "高鐵", "飛機", "船", "摩托車", "機車", "腳踏車"],
  ["上", "下", "左", "右", "左右", "前", "後", "裡", "內", "外", "旁", "旁邊", "身邊", "中間", "當中", "中心", "底", "底下"],
  ["今天", "明天", "昨天", "白天", "晚上", "夜晚", "半夜", "夜", "早上", "上午", "中午", "下午", "現在", "以前", "以後", "當時", "同時"],
  ["爸爸", "父親", "媽媽", "母親", "父母", "爺爺", "奶奶", "外公", "外婆", "哥哥", "弟弟", "兄弟", "姊姊", "姐姐", "妹妹", "伯父", "伯伯", "伯母", "叔叔", "姑姑", "阿姨", "兒子", "女兒", "孫子", "孫女"],
  ["知道", "認識", "了解", "瞭解", "明白", "懂", "記得", "忘記", "以為", "覺得", "認為", "感覺"],
  ["因為", "所以", "雖然", "但是", "可是", "不過", "如果", "要是", "只要", "不管", "不但", "而且", "或者", "或", "除了", "另外", "其實", "原來", "結果"],
  ["一定", "必須", "應該", "可以", "能", "會", "可能", "也許", "大概", "完全", "相當", "非常", "很", "太", "真", "極", "尤其", "最", "最好"],
];

const SYN_MAP = new Map<string, { group: string; rank: number }>();
SYNONYM_GROUPS.forEach((group, gIdx) => {
  group.forEach((w, wIdx) => {
    SYN_MAP.set(w, { group: `syn_${String(gIdx).padStart(2, "0")}`, rank: wIdx });
  });
});

export function getTopicOrderIndex(topic: string): number {
  const idx = TOPIC_ORDER.indexOf(topic);
  return idx >= 0 ? idx : 99;
}

export function getSynonymGroup(word: string): { group: string; rank: number } | undefined {
  return SYN_MAP.get(word.trim());
}

export function inferTopicFromMeaning(meaning = ""): string {
  const m = meaning.toLowerCase();
  if (/(ăn|uống|cơm|phở|mì|bánh|trà|cà phê|sữa|nước|thịt|cá|gà|bò|tôm|rau|quả|cam|táo|chuối|xoài|nho|nếm|ngọt|cay|mặn|chua|nấu|xào|chiên|nhà hàng|quán)/.test(m)) return "Ẩm thực";
  if (/(xe|tàu|máy bay|sân bay|ga|đường|du lịch|khách sạn|hộ chiếu|visa|bến|trạm|châu |quốc gia|đài loan|việt nam|nhật|mỹ|hàn|phương hướng|đi|đến|về)/.test(m)) return "Du lịch & Giao thông";
  if (/(mua|bán|tiền|giá|rẻ|đắt|chợ|siêu thị|cửa hàng|áo|quần|giày|mũ|màu |đỏ|xanh|vàng|đen|trắng|thanh toán|thẻ|giảm giá)/.test(m)) return "Mua sắm";
  if (/(học|trường|lớp|thầy|cô giáo|sinh viên|sách|vở|bút|thi|bài|đọc|viết|chữ|ngữ pháp|tiếng |từ điển|thư viện)/.test(m)) return "Giáo dục & Học tập";
  if (/(làm việc|công ty|giám đốc|nhân viên|họp|tăng ca|báo cáo|lương|nghề|bác sĩ|y tá|kỹ sư)/.test(m)) return "Công việc";
  if (/(bệnh|thuốc|đau|sốt|ho|khám|sức khỏe|cơ thể|đầu|tay|chân|mắt|tai|mũi|miệng|răng|tim)/.test(m)) return "Sức khỏe & Y tế";
  if (/(nhà|phòng|bếp|tủ|bàn|ghế|giường|cửa|nắng|mưa|gió|lạnh|nóng|thời tiết|cây|hoa|trăng|sao|môi trường|mùa )/.test(m)) return "Nhà cửa & Môi trường";
  if (/(bố|mẹ|ba|má|anh|chị|em|ông|bà|con|cháu|vợ|chồng|gia đình|tên|tuổi|sinh|vui|buồn|sợ|lo|yêu|ghét)/.test(m)) return "Cá nhân & Gia đình";
  if (/(ngủ|dậy|tắm|rửa|đánh răng|quét|dọn|đồng hồ|giờ|ngày|tháng|năm|sáng|trưa|chiều|tối|đêm)/.test(m)) return "Đời sống hàng ngày";
  if (/(chơi|nhạc|hát|múa|phim|ảnh|bóng|bơi|chạy|leo|thể thao|game|dã ngoại|nghỉ|cuối tuần)/.test(m)) return "Giải trí & Thể thao";
  if (/(bạn|mời|hẹn|chúc|cảm ơn|xin lỗi|hỏi|nói|chuyện|giúp|quà|thư|tiệc|xã hội|pháp luật)/.test(m)) return "Giao tiếp & Xã hội";
  return "Tính chất & Chung";
}
