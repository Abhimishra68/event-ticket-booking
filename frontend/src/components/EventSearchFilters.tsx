import { RotateCcw, Search } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ALLOWED_CATEGORIES, type EventCategory, type EventSearchParams } from '../types/api';
import { rupeesToPaise } from '../utils/format';

export interface FilterFormValues {
  name: string;
  venue: string;
  category: EventCategory | '';
  from: string;
  to: string;
  minPriceText: string;
  maxPriceText: string;
}

const DEFAULT_FILTER_VALUES: FilterFormValues = {
  name: '',
  venue: '',
  category: '',
  from: '',
  to: '',
  minPriceText: '',
  maxPriceText: '',
};

interface EventSearchFiltersProps {
  initialValues?: FilterFormValues;
  onSearch: (params: EventSearchParams, formValues: FilterFormValues) => void;
  onReset: () => void;
  isLoading?: boolean;
}

export function EventSearchFilters({
  initialValues = DEFAULT_FILTER_VALUES,
  onSearch,
  onReset,
  isLoading,
}: EventSearchFiltersProps) {
  const [name, setName] = useState(initialValues.name);
  const [venue, setVenue] = useState(initialValues.venue);
  const [category, setCategory] = useState<EventCategory | ''>(initialValues.category);
  const [from, setFrom] = useState(initialValues.from);
  const [to, setTo] = useState(initialValues.to);
  const [minPriceText, setMinPriceText] = useState(initialValues.minPriceText);
  const [maxPriceText, setMaxPriceText] = useState(initialValues.maxPriceText);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setName(initialValues.name);
    setVenue(initialValues.venue);
    setCategory(initialValues.category);
    setFrom(initialValues.from);
    setTo(initialValues.to);
    setMinPriceText(initialValues.minPriceText);
    setMaxPriceText(initialValues.maxPriceText);
    setValidationError(null);
  }, [
    initialValues.name,
    initialValues.venue,
    initialValues.category,
    initialValues.from,
    initialValues.to,
    initialValues.minPriceText,
    initialValues.maxPriceText,
  ]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);

    if (from && to && from > to) {
      setValidationError('From date cannot be after To date');
      return;
    }

    let minPrice: number | undefined;
    if (minPriceText.trim()) {
      const parsed = rupeesToPaise(minPriceText);
      if (parsed === null) {
        setValidationError('Minimum price must be a valid non-negative rupee amount');
        return;
      }
      minPrice = parsed;
    }

    let maxPrice: number | undefined;
    if (maxPriceText.trim()) {
      const parsed = rupeesToPaise(maxPriceText);
      if (parsed === null) {
        setValidationError('Maximum price must be a valid non-negative rupee amount');
        return;
      }
      maxPrice = parsed;
    }

    if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
      setValidationError('Minimum price cannot exceed maximum price');
      return;
    }

    const params: EventSearchParams = {};
    if (name.trim()) params.name = name.trim();
    if (venue.trim()) params.venue = venue.trim();
    if (category) params.category = category;
    if (from) params.from = from;
    if (to) params.to = to;
    if (minPrice !== undefined) params.minPrice = minPrice;
    if (maxPrice !== undefined) params.maxPrice = maxPrice;

    onSearch(params, {
      name: name.trim(),
      venue: venue.trim(),
      category,
      from,
      to,
      minPriceText: minPriceText.trim(),
      maxPriceText: maxPriceText.trim(),
    });
  };

  const handleReset = () => {
    setName('');
    setVenue('');
    setCategory('');
    setFrom('');
    setTo('');
    setMinPriceText('');
    setMaxPriceText('');
    setValidationError(null);
    onReset();
  };

  return (
    <section
      aria-label="Search and filter upcoming events"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
    >
      {validationError && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700"
        >
          {validationError}
        </div>
      )}

      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0">
            <label htmlFor="filter-name" className="block text-xs font-medium text-slate-700">
              Event Name
            </label>
            <input
              id="filter-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rock, Summit"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500"
            />
          </div>

          <div className="min-w-0">
            <label htmlFor="filter-venue" className="block text-xs font-medium text-slate-700">
              Venue
            </label>
            <input
              id="filter-venue"
              type="text"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="e.g. Stadium, Mumbai"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500"
            />
          </div>

          <div className="min-w-0">
            <label htmlFor="filter-category" className="block text-xs font-medium text-slate-700">
              Category
            </label>
            <select
              id="filter-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as EventCategory | '')}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">All Categories</option>
              {ALLOWED_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="grid min-w-0 grid-cols-2 gap-2">
            <div className="min-w-0">
              <label
                htmlFor="filter-min-price"
                className="block truncate text-xs font-medium text-slate-700"
              >
                Min Price (₹)
              </label>
              <input
                id="filter-min-price"
                type="text"
                inputMode="decimal"
                value={minPriceText}
                onChange={(e) => setMinPriceText(e.target.value)}
                placeholder="0"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500"
              />
            </div>
            <div className="min-w-0">
              <label
                htmlFor="filter-max-price"
                className="block truncate text-xs font-medium text-slate-700"
              >
                Max Price (₹)
              </label>
              <input
                id="filter-max-price"
                type="text"
                inputMode="decimal"
                value={maxPriceText}
                onChange={(e) => setMaxPriceText(e.target.value)}
                placeholder="5000"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="filter-from" className="block text-xs font-medium text-slate-700">
                From Date
              </label>
              <input
                id="filter-from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="filter-to" className="block text-xs font-medium text-slate-700">
                To Date
              </label>
              <input
                id="filter-to"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <button
              type="button"
              onClick={handleReset}
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              Search Events
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
