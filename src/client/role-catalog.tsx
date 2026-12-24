import { useEffect, useRef, useState } from "react";
import { IdCard, Search, X } from "lucide-react";
import { details, ROLES, roleLabels, roleText, teamOf, teams, type Role, type Rules } from "../shared/roles";
import { RoleCard } from "./reveal";
import { GuideBody, VoiceButton } from "./role-voice";

/** Defers the portrait sprite-sheet URL until the row scrolls near the viewport. */
function LazyThumb({ role }: { role: Role }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (visible || !ref.current) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: "120px 0px" },
    );
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, [visible]);
  return (
    <span
      ref={ref}
      className={"dealThumb " + role}
      data-lazy={visible ? "on" : "off"}
      aria-hidden="true"
    />
  );
}

/** Native modal showing one full holographic RoleCard on demand from the guide. */
function CardPreviewDialog({
  role,
  rules,
  onClose,
}: {
  role: Role;
  rules: Rules;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialogRef.current;
    if (!el || el.open) return;
    el.showModal();
    return () => {
      if (el.open) el.close();
    };
  }, []);
  return (
    <dialog
      ref={dialogRef}
      className="roleDialog previewDialog"
      aria-label={"การ์ด " + roleLabels[role]}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cardReview">
        <RoleCard role={role} rules={rules} />
        <div className="reviewTools">
          <VoiceButton role={role} />
          <button type="button" className="gold" onClick={onClose}>
            ปิดการ์ด
          </button>
        </div>
      </div>
    </dialog>
  );
}

const TEAM_COUNTS = teams.map((_, team) => ROLES.filter((r) => teamOf(r) === team).length);

/** Searchable, team-filtered guide for all 28 roles. Lazy-loaded only when its tab in "วิธีเล่น" opens. */
export default function RoleCatalog({ rules }: { rules: Rules }) {
  const [teamFilter, setTeamFilter] = useState<number | "all">("all");
  const [query, setQuery] = useState("");
  const [openRole, setOpenRole] = useState<Role | "">("");
  const [previewRole, setPreviewRole] = useState<Role | "">("");

  const needle = query.trim().toLowerCase();
  const visibleTeams = teams
    .map((name, team) => {
      if (teamFilter !== "all" && teamFilter !== team) return null;
      const roles = ROLES.filter((r) => {
        if (teamOf(r) !== team) return false;
        if (!needle) return true;
        const [en, th] = details[r];
        return (
          th.toLowerCase().includes(needle) ||
          en.toLowerCase().includes(needle) ||
          roleText(r, rules).toLowerCase().includes(needle)
        );
      });
      return roles.length ? { name, team, roles } : null;
    })
    .filter((g): g is { name: (typeof teams)[number]; team: number; roles: Role[] } => g !== null);

  const matchCount = visibleTeams.reduce((n, g) => n + g.roles.length, 0);

  return (
    <div className="roleCatalog">
      <div className="roleTools">
        <div className="roleSearch">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาบท เช่น หมาป่า, Seer…"
            aria-label="ค้นหาบทบาท"
          />
          {query && (
            <button
              type="button"
              className="roleClear"
              aria-label="ล้างคำค้น"
              onClick={() => setQuery("")}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="roleChips" role="group" aria-label="กรองตามฝ่าย">
          <button
            type="button"
            className="roleChip"
            aria-pressed={teamFilter === "all"}
            onClick={() => setTeamFilter("all")}
          >
            ทั้งหมด <small>{ROLES.length}</small>
          </button>
          {teams.map((name, team) => (
            <button
              key={name}
              type="button"
              className="roleChip"
              aria-pressed={teamFilter === team}
              onClick={() => setTeamFilter(teamFilter === team ? "all" : team)}
            >
              {name} <small>{TEAM_COUNTS[team]}</small>
            </button>
          ))}
        </div>
      </div>
      {matchCount === 0 ? (
        <div className="roleEmpty" role="status">
          <p>ไม่พบบทบาทที่ตรงกับ “{query.trim()}”</p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setTeamFilter("all");
            }}
          >
            แสดงทั้งหมด
          </button>
        </div>
      ) : (
        visibleTeams.map(({ name, roles }) => (
          <section key={name} className="roleGroup" aria-label={"ฝ่าย" + name}>
            <h3 className="roleGroupTitle">
              ฝ่าย{name} <small>{roles.length}</small>
            </h3>
            {roles.map((r) => {
              const isOpen = openRole === r;
              return (
                <details
                  key={r}
                  className="roleGuide"
                  open={isOpen}
                >
                  <summary
                    onClick={(e) => {
                      e.preventDefault();
                      setOpenRole(isOpen ? "" : r);
                    }}
                  >
                    <LazyThumb role={r} />
                    <span className="roleSummaryText">
                      <strong>{roleLabels[r]}</strong>
                      <span className="roleAbility">{roleText(r, rules)}</span>
                    </span>
                  </summary>
                  {isOpen && (
                    <div className="guideBody">
                      <GuideBody role={r} />
                      <div className="guideActions">
                        <VoiceButton role={r} />
                        <button
                          type="button"
                          className="cardPreviewButton"
                          onClick={() => setPreviewRole(r)}
                        >
                          <IdCard aria-hidden="true" />
                          ดูการ์ด
                          <span className="visually-hidden"> {roleLabels[r]}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </details>
              );
            })}
          </section>
        ))
      )}
      {previewRole && (
        <CardPreviewDialog
          role={previewRole}
          rules={rules}
          onClose={() => setPreviewRole("")}
        />
      )}
    </div>
  );
}
