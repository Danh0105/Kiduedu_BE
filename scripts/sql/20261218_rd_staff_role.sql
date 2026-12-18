-- Chạy bằng role kidoedu_owner (deploy.sh). Phân vai trên manufacturing.kidoedu.edu.vn. Chạy lại được.
--  RD       = Trưởng phòng R&D: lập công thức, gửi duyệt; tạo / phát hành lệnh sản xuất.
--  RD_STAFF = Nhân viên R&D (kỹ thuật): xem công thức đã duyệt, trực tiếp thực hiện lệnh sản xuất trên dây chuyền.
BEGIN;

UPDATE public.roles SET description = 'Trưởng phòng R&D: lập công thức, định lượng; tạo lệnh sản xuất'
 WHERE name = 'RD';

INSERT INTO public.roles (name, description)
SELECT 'RD_STAFF', 'Nhân viên R&D: thực hiện lệnh sản xuất trên dây chuyền'
WHERE NOT EXISTS (SELECT 1 FROM public.roles WHERE lower(name) = 'rd_staff');

COMMIT;
