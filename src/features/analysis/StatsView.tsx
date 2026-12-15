import { useState } from "react";
import { useTranslation } from "react-i18next";
import styles from "./Analysis.module.css";
import type { Count, DeckStats } from "./stats";

const BAR_HEIGHT = 104;
const KINDS = ["monster", "spell", "trap"] as const;

/** How the Main Deck splits into Monsters, Spells and Traps, as one segmented bar. */
export function Composition({ stats, title }: { stats: DeckStats; title: string }) {
  const { t, i18n } = useTranslation();
  const [tip, setTip] = useState<string | null>(null);
  const total = KINDS.reduce((sum, kind) => sum + stats.composition[kind], 0);
  const percent = new Intl.NumberFormat(i18n.language === "en" ? "en" : "it", {
    style: "percent",
    maximumFractionDigits: 1,
  });
  return (
    <div className={styles.block}>
      <div className={styles.blockHead}>
        <h3>{title}</h3>
        <span className={styles.legend}>
          {KINDS.map((kind) => (
            <span key={kind}>
              <i data-kind={kind} />
              {t(`deck.legend.${kind}`)} {stats.composition[kind]}
            </span>
          ))}
        </span>
      </div>
      <div className={styles.bar} data-empty={total === 0}>
        {KINDS.filter((kind) => stats.composition[kind] > 0).map((kind) => {
          const label = t("analysis.segment", {
            label: t(`deck.legend.${kind}`),
            count: stats.composition[kind],
            share: percent.format(stats.composition[kind] / total),
          });
          return (
            <button
              key={kind}
              type="button"
              data-kind={kind}
              aria-label={label}
              style={{ flex: stats.composition[kind] }}
              onMouseEnter={() => setTip(label)}
              onMouseLeave={() => setTip(null)}
              onFocus={() => setTip(label)}
              onBlur={() => setTip(null)}
            />
          );
        })}
        {tip && (
          <div role="status" className={styles.tip}>
            {tip}
          </div>
        )}
      </div>
    </div>
  );
}

/** Levels, tributes, monster types, attributes, Spell and Trap kinds and the Extra Deck's kinds. */
export function StatsDetails({ stats }: { stats: DeckStats }) {
  const { t } = useTranslation();
  const monsters = stats.levels.reduce((sum, count) => sum + count, 0);
  const groups: { key: string; title: string; counts: Count[]; label: (v: string) => string }[] = [
    {
      key: "races",
      title: t("analysis.races"),
      counts: stats.races,
      label: (v) => t(`values.race.${v}`, { defaultValue: v }),
    },
    {
      key: "attributes",
      title: t("analysis.attributes"),
      counts: stats.attributes,
      label: (v) => t(`values.attribute.${v}`, { defaultValue: v }),
    },
    {
      key: "spells",
      title: t("analysis.spells"),
      counts: stats.spells,
      label: (v) => t(`values.spellTrap.${v}`, { defaultValue: v }),
    },
    {
      key: "traps",
      title: t("analysis.traps"),
      counts: stats.traps,
      label: (v) => t(`values.spellTrap.${v}`, { defaultValue: v }),
    },
    {
      key: "extra",
      title: t("analysis.extra"),
      counts: stats.extra,
      label: (v) => t(`search.monsterTypes.${v}`, { defaultValue: v }),
    },
  ];
  const shown = groups.filter((group) => group.counts.length > 0);

  return (
    <>
      {monsters > 0 && (
        <div className={styles.block}>
          <div className={styles.blockHead}>
            <h3>{t("analysis.levels")}</h3>
            <span className={styles.secondary}>{t("analysis.tributes", stats.tributes)}</span>
          </div>
          <Levels levels={stats.levels} />
          <details className={styles.details}>
            <summary>{t("analysis.table")}</summary>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t("analysis.level")}</th>
                  <th scope="col" className={styles.number}>
                    {t("analysis.monsters")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {levelEntries(stats.levels).map(({ level, count }) => (
                  <tr key={level}>
                    <th scope="row">{level}</th>
                    <td className={styles.number}>{count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      )}
      {shown.length > 0 ? (
        <div className={styles.groups}>
          {shown.map((group) => (
            <CountBars
              key={group.key}
              kind={group.key}
              title={group.title}
              counts={group.counts}
              label={group.label}
            />
          ))}
        </div>
      ) : (
        monsters === 0 && <p className={styles.secondary}>{t("analysis.nothingYet")}</p>
      )}
    </>
  );
}

function CountBars({
  kind,
  title,
  counts,
  label,
}: {
  kind: string;
  title: string;
  counts: Count[];
  label: (value: string) => string;
}) {
  const highest = Math.max(1, ...counts.map(([, count]) => count));
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  return (
    <section className={styles.counts} data-kind={kind} aria-label={title}>
      <h4>
        {title}
        <span>{total}</span>
      </h4>
      <ul>
        {counts.map(([value, count]) => (
          <li key={value}>
            <span className={styles.countLabel} title={label(value)}>
              {label(value)}
            </span>
            <span className={styles.countTrack} aria-hidden="true">
              <i
                data-frame={kind === "extra" ? value : undefined}
                style={{ width: `${(count / highest) * 100}%` }}
              />
            </span>
            <span className={styles.countValue}>{count}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Levels({ levels }: { levels: number[] }) {
  const { t } = useTranslation();
  const [active, setActive] = useState<number | null>(null);
  const highest = Math.max(1, ...levels);
  const columns = { gridTemplateColumns: `repeat(${levels.length}, minmax(0, 1fr))` };
  return (
    <>
      <div className={styles.chart} style={columns}>
        {levelEntries(levels).map(({ level, count }) => {
          const tip = t("analysis.levelTip", { level, count });
          return (
            <div key={level} className={styles.column}>
              {active === level && (
                <div
                  role="status"
                  className={styles.columnTip}
                  style={{ bottom: `${(count / highest) * BAR_HEIGHT + 26}px` }}
                >
                  {tip}
                </div>
              )}
              {count === highest && <span className={styles.peak}>{count}</span>}
              <button
                type="button"
                aria-label={tip}
                className={styles.columnBar}
                style={{ height: `${(count / highest) * BAR_HEIGHT}px` }}
                onMouseEnter={() => setActive(level)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(level)}
                onBlur={() => setActive(null)}
              />
            </div>
          );
        })}
      </div>
      <div className={styles.axis} style={columns} aria-hidden="true">
        {levelEntries(levels).map(({ level }) => (
          <span key={level}>{level}</span>
        ))}
      </div>
    </>
  );
}

const levelEntries = (levels: number[]) =>
  levels.map((count, index) => ({ level: index + 1, count }));
