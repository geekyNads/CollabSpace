export const panel = "rounded-2xl border border-[#F1DFBD] bg-white p-5 shadow-sm shadow-[#21180F]/[0.02]";
export const button = "inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#C2410C] to-[#F2B600] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-[#C2410C]/20 transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-xl border border-[#F1DFBD] bg-white px-3 py-2 text-sm font-semibold text-[#21180F] transition hover:border-[#C2410C]/30 hover:bg-[#FFF9ED] disabled:cursor-not-allowed disabled:opacity-50";
export const field = "w-full rounded-xl border border-[#F1DFBD] bg-white px-3 py-2.5 text-sm text-[#21180F] outline-none transition placeholder:text-[#6E6254]/70 focus:border-[#C2410C] focus:ring-2 focus:ring-[#C2410C]/15";

export function dateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
}
