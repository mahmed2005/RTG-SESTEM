import React, { useMemo, useState, useRef, useEffect } from "react";
import { LIBYA_DELIVERY_CITIES, encodeDeliveryOption, decodeDeliveryOption } from "../data/libyaCities";

interface SearchableZonePickerProps {
  value: string;
  onChange: (encoded: string) => void;
  placeholder?: string;
  className?: string;
}

export const SearchableZonePicker: React.FC<SearchableZonePickerProps> = ({
  value,
  onChange,
  placeholder = "ابحث أو اختر المدينة / المنطقة...",
  className = "",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedLabel = useMemo(() => {
    const parsed = decodeDeliveryOption(value);
    if (!parsed) return "";
    return parsed.city === parsed.area
      ? `${parsed.city} — ${parsed.price} د.ل`
      : `${parsed.city} / ${parsed.area} — ${parsed.price} د.ل`;
  }, [value]);

  const flatOptions = useMemo(() => {
    const list: Array<{ encoded: string; city: string; area: string; price: number; label: string }> = [];
    LIBYA_DELIVERY_CITIES.forEach((city) => {
      city.areas.forEach((area) => {
        const encoded = encodeDeliveryOption(city.name, area.name, area.price);
        const label =
          city.name === area.name
            ? `${city.name} — ${area.price} د.ل`
            : `${city.name} / ${area.name} — ${area.price} د.ل`;
        list.push({ encoded, city: city.name, area: area.name, price: area.price, label });
      });
    });
    return list;
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return flatOptions;
    return flatOptions.filter(
      (opt) =>
        opt.city.toLowerCase().includes(q) ||
        opt.area.toLowerCase().includes(q) ||
        opt.label.toLowerCase().includes(q)
    );
  }, [flatOptions, query]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative">
        <i className="fa-solid fa-magnifying-glass absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400 pointer-events-none"></i>
        <input
          type="text"
          value={isOpen ? query : selectedLabel || query}
          onFocus={() => {
            setIsOpen(true);
            setQuery("");
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          placeholder={placeholder}
          className="w-full min-h-10 pr-8 pl-8 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]"
        />
        {value && !isOpen ? (
          <button
            type="button"
            onClick={() => {
              onChange("");
              setQuery("");
              setIsOpen(true);
            }}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-500 cursor-pointer"
            aria-label="مسح الاختيار"
          >
            <i className="fa-solid fa-xmark text-xs"></i>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIsOpen((v) => !v)}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
            aria-label="فتح القائمة"
          >
            <i className={`fa-solid fa-chevron-${isOpen ? "up" : "down"} text-[10px]`}></i>
          </button>
        )}
      </div>

      {isOpen && (
        <div className="absolute z-40 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-1">
          {filtered.length === 0 ? (
            <div className="px-3 py-2.5 text-center text-xs text-slate-400">
              لا توجد مدينة أو منطقة مطابقة
            </div>
          ) : (
            filtered.map((opt) => {
              const isSelected = opt.encoded === value;
              return (
                <button
                  key={opt.encoded}
                  type="button"
                  onClick={() => {
                    onChange(opt.encoded);
                    setQuery("");
                    setIsOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-right text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[#c5834e]/15 text-[#c5834e] font-black"
                      : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold"
                  }`}
                >
                  <span className="truncate">
                    {opt.city === opt.area ? opt.city : `${opt.city} / ${opt.area}`}
                  </span>
                  <span className="shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-[#c5834e]">
                    {opt.price} د.ل
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
