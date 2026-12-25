export const panel = "rounded-2xl border border-[#EAE7F2] bg-white p-5 shadow-sm shadow-[#17152B]/[0.02]";
export const button = "inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#9333EA] to-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-[#9333EA]/20 transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-xl border border-[#EAE7F2] bg-white px-3 py-2 text-sm font-semibold text-[#17152B] transition hover:border-[#9333EA]/30 hover:bg-[#F8F7FC] disabled:cursor-not-allowed disabled:opacity-50";
export const field = "w-full rounded-xl border border-[#EAE7F2] bg-white px-3 py-2.5 text-sm text-[#17152B] outline-none transition placeholder:text-[#68677A]/70 focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15";

export function dateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
}
