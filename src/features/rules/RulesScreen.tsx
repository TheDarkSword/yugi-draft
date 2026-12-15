import type { TFunction } from "i18next";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import type { DraftRules } from "../../shared/bindings/DraftRules";
import type { Rarity } from "../../shared/bindings/Rarity";
import type { RarityRow } from "../../shared/bindings/RarityRow";
import type { RulesProblem } from "../../shared/bindings/RulesProblem";
import { formatDate, normalizeText } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { Choices } from "../../shared/ui/Choices";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { NumberField } from "../../shared/ui/NumberField";
import { Panel } from "../../shared/ui/Panel";
import { TextField } from "../../shared/ui/TextField";
import { cardName } from "../cards/cardName";
import { RarityTab } from "../cards/Rarities";
import { useCardViewer } from "../cards/viewerStore";
import { PackageButtons } from "../draft/Package";
import { expectedRarities } from "./expected";
import { RarityPicker } from "./RarityPicker";
import styles from "./Rules.module.css";

const SEARCH_DELAY_MS = 150;
const RARITIES: Rarity[] = ["N", "R", "SR", "UR"];
const OFFER_MIN = 1;
const OFFER_MAX = 5;
const DEFAULT_RULES: DraftRules = {
  weights: { n: 35, r: 45, sr: 15, ur: 5 },
  urLimit: 5,
  mainPicks: 40,
  extraPicks: 15,
  highlander: false,
  offerSize: 3,
};

export function RulesScreen() {
  const { t } = useTranslation();
  const view = useAsync(() => commands.rarityView(), []);
  const cubes = useAsync(() => commands.cubesList(), []);
  return (
    <div className={styles.page}>
      <RarityPanel rows={view.data ?? []} error={view.error} onChange={view.reload} />
      <div className={styles.side}>
        <RulesPanel />
        <Panel title={t("rules.shareTitle")}>
          <p className={styles.hint}>{t("rules.shareBody")}</p>
          <PackageButtons
            cubes={cubes.data ?? []}
            rarities={view.data?.length ?? 0}
            onImported={() => {
              view.reload();
              cubes.reload();
            }}
          />
        </Panel>
      </div>
    </div>
  );
}

function RarityPanel({
  rows,
  error,
  onChange,
}: {
  rows: RarityRow[];
  error: unknown;
  onChange: () => void;
}) {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<RarityRow[]>([]);
  const [failure, setFailure] = useState<unknown>();
  const [copying, setCopying] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: candidates are fetched again after every change, to show the new rarity
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setCandidates([]);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      commands
        .rarityCandidates(text)
        .then((found) => current && setCandidates(found))
        .catch(() => {});
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, rows]);

  const shown = useMemo(() => {
    const collator = new Intl.Collator(cardsLanguage === "en" ? "en" : "it", {
      sensitivity: "base",
    });
    const filter = normalizeText(query.trim());
    const matches = filter
      ? rows.filter(
          (row) =>
            normalizeText(cardName(row, cardsLanguage)).includes(filter) ||
            normalizeText(row.nameEn).includes(filter),
        )
      : rows;
    const listed = new Set(rows.map((row) => row.cardId));
    const others = filter ? candidates.filter((row) => !listed.has(row.cardId)) : [];
    return [...matches, ...others].sort(
      (a, b) =>
        Number(b.rarity !== null) - Number(a.rarity !== null) ||
        collator.compare(cardName(a, cardsLanguage), cardName(b, cardsLanguage)),
    );
  }, [rows, query, candidates, cardsLanguage]);

  const change = async (row: RarityRow, rarity: Rarity | null) => {
    try {
      setFailure(undefined);
      await commands.raritySet(row.cardId, rarity);
      onChange();
    } catch (reason) {
      setFailure(reason);
    }
  };

  return (
    <Panel
      title={t("rules.rarityTitle")}
      tutorial="rarity-panel"
      className={styles.rarityPanel}
      actions={<Button onClick={() => setCopying(true)}>{t("rules.copyFrom")}</Button>}
    >
      <p className={styles.hint}>{t("rules.rarityIntro")}</p>
      <TextField
        icon={
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
        }
        placeholder={t("rules.search")}
        aria-label={t("rules.search")}
        clearLabel={t("search.clearText")}
        value={query}
        onChange={setQuery}
      />
      <ErrorMessage error={error ?? failure} />
      <div className={styles.scroller}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t("rules.card")}</th>
              <th scope="col">{t("rules.rarity")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.cardId} data-changed={row.rarity !== null}>
                <th scope="row">
                  <button
                    type="button"
                    className={styles.cardName}
                    onClick={() =>
                      useCardViewer.getState().show(
                        shown.map((item) => item.cardId),
                        shown.indexOf(row),
                      )
                    }
                  >
                    {cardName(row, cardsLanguage)}
                  </button>
                </th>
                <td>
                  <RarityPicker
                    name={cardName(row, cardsLanguage)}
                    rarity={row.rarity ?? row.masterDuel ?? "N"}
                    masterDuel={row.masterDuel}
                    changed={row.rarity !== null}
                    onChange={(rarity) => void change(row, rarity)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className={styles.empty}>{query.trim() ? t("rules.noMatch") : t("rules.noChanges")}</p>
        )}
      </div>
      <p className={styles.footer}>{t("rules.count", { count: rows.length })}</p>
      <CopyDialog
        open={copying}
        onClose={() => setCopying(false)}
        onCopied={() => {
          setCopying(false);
          onChange();
        }}
      />
    </Panel>
  );
}

function CopyDialog({
  open,
  onClose,
  onCopied,
}: {
  open: boolean;
  onClose: () => void;
  onCopied: () => void;
}) {
  const { t, i18n } = useTranslation();
  const activeId = useAppStore((state) => state.profile?.id);
  const profiles = useAsync(() => (open ? commands.profilesList() : Promise.resolve([])), [open]);
  const sources = (profiles.data ?? []).filter(
    (profile) => profile.kind === "draft" && profile.id !== activeId && !profile.archived,
  );
  const [from, setFrom] = useState<number | null>(null);
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState<unknown>();
  const source = sources.find((profile) => profile.id === from) ?? sources[0];

  return (
    <ConfirmDialog
      open={open}
      wide
      title={t("rules.copyTitle")}
      confirmLabel={t("rules.copyConfirm")}
      cancelLabel={t("common.cancel")}
      danger={replace}
      canConfirm={source !== undefined}
      onCancel={onClose}
      onConfirm={() => {
        if (!source) return;
        commands
          .rarityCopyFrom(source.id, replace)
          .then(onCopied)
          .catch((reason: unknown) => setError(reason));
      }}
    >
      {sources.length === 0 ? (
        <p className={styles.dialogText}>{t("rules.copyNone")}</p>
      ) : (
        <div className={styles.copy}>
          <Choices<number>
            name="copy-source"
            legend={t("rules.copySource")}
            value={source?.id ?? 0}
            options={sources.map((profile) => ({
              value: profile.id,
              label: profile.name,
              hint: t("profiles.draftMeta", {
                count: profile.drafts,
                decks: profile.decks,
                date: formatDate(profile.lastUsedAt, i18n.language),
              }),
            }))}
            onChange={setFrom}
          />
          <Choices<boolean>
            name="copy-mode"
            legend={t("rules.copyMode")}
            columns={2}
            value={replace}
            options={[
              { value: false, label: t("rules.copyMerge"), hint: t("rules.copyMergeHint") },
              { value: true, label: t("rules.copyReplace"), hint: t("rules.copyReplaceHint") },
            ]}
            onChange={setReplace}
          />
        </div>
      )}
      <ErrorMessage error={error} />
    </ConfirmDialog>
  );
}

function problemText(problem: RulesProblem, t: TFunction): string {
  switch (problem.kind) {
    case "weightsTotal":
      return problem.total < 100
        ? t("rules.problems.weightsLow", { total: problem.total, missing: 100 - problem.total })
        : t("rules.problems.weightsHigh", { total: problem.total, extra: problem.total - 100 });
    case "onlyUltraRare":
      return t("rules.problems.onlyUltraRare");
    case "mainTooFew":
      return t("rules.problems.mainTooFew", { picks: problem.picks, min: problem.min });
    case "offerSize":
      return t("rules.problems.offerSize", { min: problem.min, max: problem.max });
    case "sideFull":
      return t("rules.problems.sideFull", {
        main: problem.mainOver,
        extra: problem.extraOver,
        total: problem.mainOver + problem.extraOver,
        room: problem.room,
      });
  }
}

function RulesPanel() {
  const { t } = useTranslation();
  const saved = useAsync(() => commands.draftRules(), []);
  const [rules, setRules] = useState<DraftRules | null>(null);
  const [problems, setProblems] = useState<RulesProblem[]>([]);
  const [error, setError] = useState<unknown>();
  const current = rules ?? saved.data ?? null;

  useEffect(() => {
    if (!current) return;
    let live = true;
    commands
      .draftRulesCheck(current)
      .then((found) => live && setProblems(found))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [current]);

  if (!current)
    return (
      <Panel title={t("rules.draftTitle")}>
        <ErrorMessage error={saved.error} />
      </Panel>
    );

  const set = (patch: Partial<DraftRules>) => setRules({ ...current, ...patch });
  const weight = (rarity: Rarity, value: number) =>
    set({ weights: { ...current.weights, [rarity.toLowerCase()]: value } });
  const total = current.weights.n + current.weights.r + current.weights.sr + current.weights.ur;
  const changed = JSON.stringify(current) !== JSON.stringify(saved.data);
  const rounds = summary(current, t);

  return (
    <Panel title={t("rules.draftTitle")} tutorial="draft-rules">
      <fieldset className={styles.group}>
        <legend>{t("rules.weights")}</legend>
        <div className={styles.weights}>
          {RARITIES.map((rarity) => (
            <div key={rarity} className={styles.weight}>
              <RarityTab rarity={rarity} />
              <NumberField
                label={t("rules.weightOf", { rarity })}
                value={current.weights[rarity.toLowerCase() as "n" | "r" | "sr" | "ur"]}
                max={100}
                onChange={(value) => weight(rarity, value)}
              />
            </div>
          ))}
        </div>
        <span className={styles.total} data-ok={total === 100}>
          {t("rules.total", { total })}
        </span>
        {total === 100 && <Average rules={current} />}
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t("rules.urLimit")}</legend>
        <div className={styles.row}>
          <button
            type="button"
            role="switch"
            className={styles.switch}
            aria-checked={current.urLimit !== null}
            onClick={() => set({ urLimit: current.urLimit === null ? 5 : null })}
          >
            <span className={styles.track} />
            {t("rules.urLimitOn")}
          </button>
          {current.urLimit !== null && (
            <NumberField
              label={t("rules.urLimitValue")}
              value={current.urLimit}
              max={99}
              onChange={(urLimit) => set({ urLimit })}
            />
          )}
        </div>
        <p className={styles.hint}>
          {current.urLimit === null
            ? t("rules.urLimitOffHint")
            : t("rules.urLimitHint", { count: current.urLimit })}
        </p>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t("rules.picks")}</legend>
        <div className={styles.picks}>
          <span>{t("rules.mainPicks")}</span>
          <NumberField
            label={t("rules.mainPicks")}
            value={current.mainPicks}
            min={1}
            max={99}
            onChange={(mainPicks) => set({ mainPicks })}
          />
          <span>{t("rules.extraPicks")}</span>
          <NumberField
            label={t("rules.extraPicks")}
            value={current.extraPicks}
            max={99}
            onChange={(extraPicks) => set({ extraPicks })}
          />
        </div>
        <p className={styles.hint}>{rounds}</p>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t("rules.offerSize")}</legend>
        <div className={styles.row}>
          <NumberField
            label={t("rules.offerSizeValue")}
            value={current.offerSize}
            min={OFFER_MIN}
            max={OFFER_MAX}
            onChange={(offerSize) => set({ offerSize })}
          />
        </div>
        <p className={styles.hint}>{t("rules.offerSizeHint", { count: current.offerSize })}</p>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t("rules.copies")}</legend>
        <button
          type="button"
          role="switch"
          className={styles.switch}
          aria-checked={current.highlander}
          onClick={() => set({ highlander: !current.highlander })}
        >
          <span className={styles.track} />
          {t("rules.highlander")}
        </button>
        <p className={styles.hint}>
          {current.highlander ? t("rules.highlanderOn") : t("rules.highlanderOff")}
        </p>
      </fieldset>
      {problems.length > 0 && (
        <ul className={styles.problems}>
          {problems.map((problem) => (
            <li key={problem.kind}>{problemText(problem, t)}</li>
          ))}
        </ul>
      )}
      <ErrorMessage error={error} />
      <div className={styles.actions}>
        <span className={styles.state}>{changed ? t("rules.unsaved") : t("rules.saved")}</span>
        <Button onClick={() => setRules(DEFAULT_RULES)}>{t("rules.defaults")}</Button>
        <Button
          variant="primary"
          disabled={!changed || problems.length > 0}
          onClick={() => {
            setError(undefined);
            commands
              .draftRulesSave(current)
              .then(() => {
                setRules(null);
                saved.reload();
              })
              .catch((reason: unknown) => setError(reason));
          }}
        >
          {t("rules.save")}
        </Button>
      </div>
    </Panel>
  );
}

/** How the picks fall in the Draft, as the Arena does it: five rounds of Main then Extra. */
function Average({ rules }: { rules: DraftRules }) {
  const { t, i18n } = useTranslation();
  const expected = useMemo(() => expectedRarities(rules), [rules]);
  if (!expected) return null;
  const number = new Intl.NumberFormat(i18n.language === "en" ? "en" : "it", {
    maximumFractionDigits: 1,
  });
  return (
    <div className={styles.average}>
      <span className={styles.averageLabel}>{t("rules.average")}</span>
      <ul>
        {RARITIES.map((rarity) => (
          <li key={rarity}>
            <RarityTab rarity={rarity} />
            {number.format(expected[rarity.toLowerCase() as keyof typeof expected])}
          </li>
        ))}
      </ul>
      <p className={styles.hint}>{t("rules.averageHint")}</p>
    </div>
  );
}

function summary(rules: DraftRules, t: TFunction): string {
  const part = (total: number, round: number) =>
    Math.floor((total * (round + 1)) / 5) - Math.floor((total * round) / 5);
  const rounds = [0, 1, 2, 3, 4].map((round) => [
    part(rules.mainPicks, round),
    part(rules.extraPicks, round),
  ]);
  const even = rounds.every(([m, e]) => m === rounds[0]?.[0] && e === rounds[0]?.[1]);
  const total = rules.mainPicks + rules.extraPicks;
  if (rules.extraPicks === 0) return t("rules.roundsMainOnly", { total });
  return even
    ? t("rules.roundsEven", {
        total,
        main: rounds[0]?.[0] ?? 0,
        extra: rounds[0]?.[1] ?? 0,
      })
    : t("rules.roundsUneven", { total });
}
