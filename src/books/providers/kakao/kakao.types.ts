export type ResponseKakaoSearchBook = {
  meta: {
    total_count: number;
    pageable_count: number;
    is_end: boolean;
  };
  documents: KakaoDocument[];
};

export type KakaoDocument = {
  title: string;
  contents: string;
  url: string;
  isbn: string; // ISBN10과 ISBN13이 공백으로 이어져 올 수 있다(parseKakaoIdentifier 참고)
  datetime: string; // ISO 8601, KST 자정
  authors: string[];
  publisher: string;
  translators: string[];
  price: number;
  sale_price: number;
  thumbnail: string;
  status: string; // 판매 상태(정상, 품절, 절판 등)
};
