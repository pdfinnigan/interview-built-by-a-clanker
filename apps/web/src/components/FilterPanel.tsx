import { useEffect, useState } from "react";
import {
  personaFilterSchema,
  specialtySchema,
  tierSchema,
  type PersonaFilter,
  type PersonaSpecialty,
  type PersonaTier,
} from "@acme/shared";

type SortOption = NonNullable<PersonaFilter["sort"]>;

const sortLabels: Record<SortOption, string> = {
  "rating-desc": "Top Rated",
  "price-asc": "Price: Low to High",
  "price-desc": "Price: High to Low",
  "name-asc": "Name: A-Z",
};

interface FilterPanelProps {
  specialty?: PersonaSpecialty;
  tier?: PersonaTier;
  sort?: SortOption;
  /** Integer cents. */
  minPrice?: number;
  /** Integer cents. */
  maxPrice?: number;
  onSpecialtyChange: (v: PersonaSpecialty | undefined) => void;
  onTierChange: (v: PersonaTier | undefined) => void;
  onSortChange: (v: SortOption | undefined) => void;
  /** Called with integer cents (undefined clears the bound). */
  onPriceChange: (range: { minPrice?: number; maxPrice?: number }) => void;
}

/**
 * Keeps only what a dollar amount can contain: digits, one decimal point and
 * at most two decimal places. Typed letters/symbols never appear; a pasted
 * "$1,000.505" becomes "1000.50".
 */
export function sanitizeDollarInput(raw: string): string {
  const digitsAndDots = raw.replace(/[^\d.]/g, "");
  const dot = digitsAndDots.indexOf(".");
  if (dot === -1) return digitsAndDots;
  const whole = digitsAndDots.slice(0, dot);
  const frac = digitsAndDots.slice(dot + 1).replace(/\./g, "").slice(0, 2);
  return `${whole}.${frac}`;
}

/** "60", "60.5", ".5" → integer cents; "" → undefined; anything else → null (invalid). */
export function parseDollarsToCents(input: string): number | undefined | null {
  const cleaned = sanitizeDollarInput(input);
  if (cleaned === ".") return null;
  if (cleaned === "") return undefined;
  if (!/^\d*(\.\d{0,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

/** Integer cents → "60.00" for display in a dollar input. */
export function centsToDollarInput(cents: number | undefined): string {
  return cents === undefined ? "" : (cents / 100).toFixed(2);
}

function PriceInput({
  label,
  cents,
  placeholder,
  onCommit,
}: {
  label: string;
  cents: number | undefined;
  placeholder: string;
  /** Return false to reject the value; the box reverts. */
  onCommit: (cents: number | undefined) => boolean;
}) {
  const [text, setText] = useState(centsToDollarInput(cents));

  // Keep the box in sync when the URL changes (back button, "Clear filters").
  useEffect(() => setText(centsToDollarInput(cents)), [cents]);

  const commit = () => {
    const parsed = parseDollarsToCents(text);
    if (parsed === null) {
      setText(centsToDollarInput(cents)); // invalid → revert
      return;
    }
    if (parsed !== cents && !onCommit(parsed)) {
      setText(centsToDollarInput(cents));
      return;
    }
    setText(centsToDollarInput(parsed));
  };

  return (
    <label className="flex-1 min-w-0">
      <span className="block text-xs text-gray-500 mb-1">{label}</span>
      <span className="flex items-center px-2 py-2 bg-white border border-gray-200 rounded-lg focus-within:ring-2 focus-within:ring-indigo-500">
        <span className="text-sm text-gray-400 mr-1">$</span>
        <input
          type="text"
          inputMode="decimal"
          aria-label={label}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(sanitizeDollarInput(e.target.value))}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          className="w-full min-w-0 text-sm text-gray-700 outline-none bg-transparent"
        />
      </span>
    </label>
  );
}

export function FilterPanel({
  specialty,
  tier,
  sort,
  minPrice,
  maxPrice,
  onSpecialtyChange,
  onTierChange,
  onSortChange,
  onPriceChange,
}: FilterPanelProps) {
  const [priceError, setPriceError] = useState<string | null>(null);

  const commitPrice = (range: { minPrice?: number; maxPrice?: number }) => {
    const result = personaFilterSchema.safeParse(range);
    if (!result.success) {
      setPriceError(result.error.issues[0]?.message ?? "Invalid price range");
      return false;
    }
    setPriceError(null);
    onPriceChange(range);
    return true;
  };

  return (
    <div className="lg:w-56 flex-shrink-0 space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-gray-900 mb-3">Specialty</h3>
        <div className="flex flex-wrap lg:flex-col gap-2">
          {specialtySchema.options.map((s) => (
            <button
              key={s}
              onClick={() =>
                onSpecialtyChange(specialty === s ? undefined : s)
              }
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors text-left ${
                specialty === s
                  ? "bg-indigo-100 text-indigo-700"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-gray-900 mb-3">Tier</h3>
        <div className="flex flex-wrap lg:flex-col gap-2">
          {tierSchema.options.map((t) => (
            <button
              key={t}
              onClick={() => onTierChange(tier === t ? undefined : t)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors text-left ${
                tier === t
                  ? "bg-indigo-100 text-indigo-700"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-gray-900 mb-3">
          Price (per month)
        </h3>
        <div className="flex gap-2">
          <PriceInput
            label="Min price"
            cents={minPrice}
            placeholder="0.00"
            onCommit={(c) => commitPrice({ minPrice: c, maxPrice })}
          />
          <PriceInput
            label="Max price"
            cents={maxPrice}
            placeholder="Any"
            onCommit={(c) => commitPrice({ minPrice, maxPrice: c })}
          />
        </div>
        {priceError && (
          <p role="alert" className="mt-2 text-xs text-red-600">
            {priceError}
          </p>
        )}
      </div>

      <div>
        <h3 className="text-sm font-semibold text-gray-900 mb-3">Sort By</h3>
        <select
          value={sort ?? ""}
          onChange={(e) =>
            onSortChange((e.target.value || undefined) as SortOption | undefined)
          }
          className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm text-gray-700 focus:ring-2 focus:ring-indigo-500 outline-none"
        >
          <option value="">Default</option>
          {(Object.entries(sortLabels) as [SortOption, string][]).map(
            ([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ),
          )}
        </select>
      </div>
    </div>
  );
}
