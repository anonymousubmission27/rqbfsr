import type { RoleInfo } from "../lib/roles";

const BODY = `M${Array.from({ length: 41 }, (_, i) => { const t = Math.PI * i / 40; return `${(2.7 * Math.cos(t)).toFixed(2)} ${(3 - 2.65 * Math.sin(t) ** 0.8).toFixed(2)}`; }).join("L")}Z`;
const Person = ({ children }: { children?: React.ReactNode }) => <><path d={BODY} /><circle cy="-1.6" r="1.6" />{children}</>;
const Glasses = () => (
  <g className="role-cut line"><circle cx="-.68" cy="-1.7" r=".48" /><circle cx=".68" cy="-1.7" r=".48" /><path d="M-.2 -1.7H.2" /></g>
);
const Tie = () => <path className="role-cut" d="M-.45 .25H.45L.18 .8L.5 2.1L0 2.7L-.5 2.1L-.18 .8Z" />;

export default function RoleIcon({ role, size = 20 }: { role: Pick<RoleInfo, "id" | "swatch">; size?: number }) {
  return (
    <svg className={`role-key ${role.swatch}`} viewBox="-3.3 -3.45 6.6 6.7" width={size} height={size} aria-hidden="true">
      {role.id === "author"
        ? <><g className="role-back" transform="translate(1.02 -.3) scale(.84)"><Person /></g><g className="role-halo" transform="translate(-.98 .3) scale(.84)"><Person /></g><g transform="translate(-.98 .3) scale(.84)"><Person /></g></>
        : <Person>{role.id === "reviewer" ? <Glasses /> : role.id === "meta" || role.id === "chair" ? <Tie /> : null}</Person>}
    </svg>
  );
}
