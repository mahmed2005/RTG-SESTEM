export interface PaymentMethodOption {
  value: string;
  label: string;
}

export const PAYMENT_METHODS: PaymentMethodOption[] = [
  { value: "كاش", label: "كاش" },
  { value: "خدمات سداد", label: "خدمات سداد" },
  { value: "خدمات تداول", label: "خدمات تداول" },
  { value: "بطاقة مصرفية", label: "بطاقة مصرفية" },
  { value: "حوالة مصرفية", label: "حوالة مصرفية" },
  { value: "ادفع لي", label: "ادفع لي" },
  { value: "يسر باي", label: "يسر باي" },
  { value: "مصرفي باي", label: "مصرفي باي" },
  { value: "موبي كاش", label: "موبي كاش" },
  { value: "سمارت باي", label: "سمارت باي" },
  { value: "محفظة إيفو", label: "محفظة إيفو" },
  { value: "جي باي (GPay)", label: "جي باي (GPay)" },
  { value: "حولّي", label: "حولّي" },
  { value: "أتيب باي (ATIB Pay)", label: "أتيب باي (ATIB Pay)" },
  { value: "عملة (OMLA)", label: "عملة (OMLA)" },
  { value: "RUNPAY", label: "RUNPAY" },
];
