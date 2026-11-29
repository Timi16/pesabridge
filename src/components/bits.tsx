import Link from "next/link";
import type { CSSProperties } from "react";

export function Logo({ size, gap }: { size: string; gap: string }) {
  return (
    <span className="logo" role="img" aria-label="PesaBridge" style={{ "--s": size } as CSSProperties}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path d="M21 112V52A29 29 0 0 1 79 52V112" fill="none" stroke={gap} strokeWidth="8.5" />
        <path d="M38.500 112V57A11.500 11.500 0 0 1 61.500 57V112" fill="none" stroke={gap} strokeWidth="8" />
      </svg>
    </span>
  );
}

export const Brand = () => (
  <Link href="/" className="brand" aria-label="PesaBridge home">
    <Logo size="32px" gap="#fff" />
    <span>PesaBridge</span>
  </Link>
);

// eslint-disable-next-line @next/next/no-img-element
export const Kenya = ({ size }: { size: number }) => <img src="/flags/ke.svg" alt="Kenya" width={size} height={size} style={{ borderRadius: "50%" }} />;
// eslint-disable-next-line @next/next/no-img-element
export const Usdc = ({ size }: { size: number }) => <img src="/usdc.svg" alt="USDC" width={size} height={size} />;

export function Icon({ d, size = 18, w = 2 }: { d: string; size?: number; w?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
export const I = {
  right: "M4 12H20M13 5L20 12L13 19",
  left: "M20 12H4M11 5L4 12L11 19",
  swap: "M4 8H20M16 4L20 8L16 12M20 16H4M8 12L4 16L8 20",
  clock: "M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3M12 7V12L15.5 14",
  bolt: "M13 2L4 14H11L10 22L20 9H13Z",
  bill: "M5 3H19V21L16 19L12 21L8 19L5 21ZM8.5 8H15.5M8.5 12H15.5",
  lock: "M4 10H20V21H4ZM8 10V7a4 4 0 0 1 8 0V10",
  eye: "M2 12C5 6.500 8.500 4.500 12 4.500S19 6.500 22 12C19 17.500 15.500 19.500 12 19.500S5 17.500 2 12ZM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  back: "M4 10H15A5 5 0 0 1 15 20H9M8 6L4 10L8 14",
  copy: "M8 8H20V20H8ZM16 8V4H4V16H8",
  check: "M5 12.5L10 17.5L19 7",
  cross: "M6 6L18 18M18 6L6 18",
  minus: "M5 12H19",
  glass: "M7 3H17M7 21H17M8 3C8 9 16 9 16 12C16 15 8 15 8 21M16 3C16 9 8 9 8 12C8 15 16 15 16 21",
};
export const Solid = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1A1A1B" /><path d="M7 12.5L10.5 16L17 8.500" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Dashed = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="none" stroke="#5C5C62" strokeWidth="1.8" strokeDasharray="3 2.5" /><path d="M7.5 12.5L10.500 15.500L16.500 9" fill="none" stroke="#5C5C62" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Ring = ({ size = 20 }: { size?: number }) => (
  <svg className="wait" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="none" stroke="#1A1A1B" strokeWidth="4" /></svg>
);
export const Bad = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="none" stroke="#1A1A1B" strokeWidth="1.8" /><path d="M8 8L16 16M16 8L8 16" stroke="#1A1A1B" strokeWidth="2.4" strokeLinecap="round" /></svg>
);
export const Info = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1A1A1B" /><path d="M12 11V17M12 7.200V7.400" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" /></svg>
);
