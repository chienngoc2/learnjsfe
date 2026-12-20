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
  return "Từ nối & Khác";
}
