// From the file, not the `@propertypro/ui` barrel: a server component importing
// the barrel ships every `'use client'` module it re-exports. The shell used to
// carry part of that weight (NavRail and Dialog); once web stopped using
// NavRail, 32 pages would have gained about 12 KiB and /dashboard/leases went
// 4.6 KiB over the hard budget. Measured 2026-12-01 on local production builds,
// main vs this line: compliance 1158.6 -> 1138.4 KiB, leases 1152.8 -> 1110.9,
// announcements about -60, dashboard +4.0 (1147.0), web aggregate 1400.0 -> 1393.5.
export { Button, buttonVariants, type ButtonProps } from '@propertypro/ui/components/ui/button';
