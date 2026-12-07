import { splitTagName } from './tags.service';

describe('splitTagName', () => {
  it('tách theo dấu phẩy, chấm phẩy, xuống dòng; bỏ trống và trùng', () => {
    expect(splitTagName('Hàng chính hãng, 12 tháng')).toEqual(['Hàng chính hãng', '12 tháng']);
    expect(splitTagName(' a ;b\n, A ,,  ')).toEqual(['a', 'b']);
    expect(splitTagName('Bán chạy')).toEqual(['Bán chạy']);
  });
});
