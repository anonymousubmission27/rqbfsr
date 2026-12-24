import type { RoleInfo } from "../lib/roles";
import Icon, { type IconName } from "./Icon";

const ICON: Record<RoleInfo["id"], IconName> = { external: "eye", author: "pen", reviewer: "review", meta: "layers", chair: "scales" };

/** The sign of a perspective, on the colour it has in the ring and in the graphs. */
export default function RoleIcon({ role, size = 20 }: { role: RoleInfo; size?: number }) {
  return <span className={`role-key ${role.swatch}`} style={{ width: size, height: size }} aria-hidden="true"><Icon name={ICON[role.id]} size={Math.round(size * 0.62)} /></span>;
}
