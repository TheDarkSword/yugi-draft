import { open, save } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands, errorPayload } from "../../shared/api/commands";
import type { CsvPreview } from "../../shared/bindings/CsvPreview";
import type { CubeCard } from "../../shared/bindings/CubeCard";
import type { CubeSummary } from "../../shared/bindings/CubeSummary";
import type { Rarity } from "../../shared/bindings/Rarity";
import { cardImageUrl } from "../../shared/cardImage";
import { normalizeText } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";
import { useCardLanguage } from "../../shared/preferences";
import { Button } from "../../shared/ui/Button";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Panel } from "../../shared/ui/Panel";
import { PromptDialog } from "../../shared/ui/PromptDialog";
import { TextField } from "../../shared/ui/TextField";
import { CardTile } from "../cards/CardTile";
import { cardName } from "../cards/cardName";
import { Rarities, RarityTab } from "../cards/Rarities";
import { useCardViewer } from "../cards/viewerStore";
import { PackageButtons } from "../draft/Package";
import { RarityPicker } from "../rules/RarityPicker";
import { CubeEditDialog } from "./CubeEditDialog";
import styles from "./Cubes.module.css";

const SEARCH_DELAY_MS = 150;
const RANK: Record<Rarity, number> = { UR: 0, SR: 1, R: 2, N: 3 };

export function CubesScreen() {
  const { t } = useTranslation();
  const showNotice = useAppStore((state) => state.showNotice);
  const list = useAsync(() => commands.cubesList(), []);
  const rarities = useAsync(() => commands.rarityView(), []);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [csv, setCsv] = useState<CsvPreview | null>(null);
  const cubes = list.data ?? [];
  const key = selected ?? cubes[0]?.key ?? null;

  const fail = (error: unknown) => {
    const { kind, message } = errorPayload(error);
    showNotice(t(`errors.${kind}`, { message }));
  };

  const pickCsv = async () => {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (typeof path !== "string") return;
    try {
      setCsv(await commands.cubeImportPreview(path));
    } catch (error) {
      fail(error);
    }
  };

  const created = (made: string) => {
    list.reload();
    setSelected(made);
  };

  return (
    <div className={styles.page}>
      <Panel
        title={t("cubes.title")}
        tutorial="cubes-list"
        className={styles.listPanel}
        actions={
          <div className={styles.headerActions}>
            <Button variant="primary" onClick={() => setCreating(true)}>
              {t("cubes.new")}
            </Button>
            <Button onClick={() => void pickCsv()} data-tutorial="cubes-csv">
              {t("cubes.importCsv")}
            </Button>
          </div>
        }
      >
        <ErrorMessage error={list.error} />
        <ul className={styles.list}>
          {cubes.map((cube) => (
            <CubeRow
              key={cube.key}
              cube={cube}
              active={cube.key === key}
              onOpen={() => setSelected(cube.key)}
            />
          ))}
        </ul>
        <div className={styles.share}>
          <span className={styles.shareTitle}>{t("cubes.share")}</span>
          <p className={styles.hint}>{t("cubes.shareHint")}</p>
          <PackageButtons
            cubes={cubes}
            rarities={rarities.data?.length ?? 0}
            onImported={() => {
              list.reload();
              rarities.reload();
            }}
          />
        </div>
      </Panel>
      {key && (
        <CubeDetail
          key={key}
          cubeKey={key}
          onChanged={list.reload}
          onRarityChanged={() => {
            list.reload();
            rarities.reload();
          }}
          onCreated={created}
          onDeleted={() => {
            setSelected(null);
            list.reload();
          }}
        />
      )}
      <PromptDialog
        open={creating}
        title={t("cubes.newTitle")}
        label={t("cubes.name")}
        initial=""
        confirmLabel={t("cubes.create")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setCreating(false)}
        onConfirm={(name) => {
          setCreating(false);
          commands.cubeCreate(name, "", []).then(created).catch(fail);
        }}
      />
      <CsvDialog
        preview={csv}
        onCancel={() => setCsv(null)}
        onConfirm={(name) => {
          const cards = csv?.cards ?? [];
          setCsv(null);
          commands.cubeCreate(name, "", cards).then(created).catch(fail);
        }}
      />
    </div>
  );
}

function CubeRow({
  cube,
  active,
  onOpen,
}: {
  cube: CubeSummary;
  active: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  return (
    <li>
      <button type="button" className={styles.row} aria-current={active} onClick={onOpen}>
        {cube.coverCardId !== null ? (
          <img className={styles.cover} src={cardImageUrl(cube.coverCardId)} alt="" />
        ) : (
          <span className={styles.cover} />
        )}
        <span className={styles.rowText}>
          <span className={styles.rowName}>
            {cube.name}
            {cube.fixed && <span className={styles.fixed}>{t("cubes.fixed")}</span>}
          </span>
          <span className={styles.meta}>
            {t("cubes.counts", { count: cube.cards, main: cube.main, extra: cube.extra })}
          </span>
        </span>
      </button>
    </li>
  );
}

function CsvDialog({
  preview,
  onCancel,
  onConfirm,
}: {
  preview: CsvPreview | null;
  onCancel: () => void;
  onConfirm: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(preview?.name ?? "");
  const [shown, setShown] = useState(preview);
  if (preview !== shown) {
    setShown(preview);
    setName(preview?.name ?? "");
  }
  return (
    <ConfirmDialog
      open={preview !== null}
      wide
      title={t("cubes.csvTitle")}
      confirmLabel={t("cubes.create")}
      cancelLabel={t("common.cancel")}
      canConfirm={name.trim().length > 0 && (preview?.cards.length ?? 0) > 0}
      onCancel={onCancel}
      onConfirm={() => onConfirm(name)}
    >
      {preview && (
        <div className={styles.dialog}>
          <div className={styles.field}>
            <span>{t("cubes.name")}</span>
            <TextField
              value={name}
              maxLength={60}
              aria-label={t("cubes.name")}
              onChange={setName}
            />
          </div>
          <p>
            {t("cubes.csvFound", { count: preview.cards.length })}
            {preview.byName > 0 && ` ${t("cubes.csvByName", { count: preview.byName })}`}
          </p>
          {preview.unknown.length > 0 && (
            <div className={styles.unknown}>
              <p>{t("cubes.csvUnknown", { count: preview.unknown.length })}</p>
              <ul>
                {preview.unknown.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </ConfirmDialog>
  );
}

function CubeDetail({
  cubeKey,
  onChanged,
  onRarityChanged,
  onCreated,
  onDeleted,
}: {
  cubeKey: string;
  onChanged: () => void;
  onRarityChanged: () => void;
  onCreated: (key: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const showNotice = useAppStore((state) => state.showNotice);
  const view = useAsync(() => commands.cubeOpen(cubeKey), [cubeKey]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [cloning, setCloning] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const data = view.data;

  const groups = useMemo(() => {
    const collator = new Intl.Collator(cardsLanguage === "en" ? "en" : "it", {
      sensitivity: "base",
    });
    const sorted = [...(data?.cards ?? [])].sort(
      (a, b) =>
        RANK[a.rarity] - RANK[b.rarity] ||
        collator.compare(cardName(a, cardsLanguage), cardName(b, cardsLanguage)),
    );
    return {
      main: sorted.filter((card) => !card.extra),
      extra: sorted.filter((card) => card.extra),
    };
  }, [data, cardsLanguage]);

  const fail = (error: unknown) => {
    const { kind, message } = errorPayload(error);
    showNotice(t(`errors.${kind}`, { message }));
  };

  const act = async (action: () => Promise<unknown>, after = onChanged) => {
    try {
      await action();
      view.reload();
      after();
    } catch (error) {
      fail(error);
    }
  };

  if (!data)
    return (
      <Panel className={styles.detail}>
        <ErrorMessage error={view.error} />
      </Panel>
    );

  const { summary } = data;
  const own = summary.fixed === null;
  const select = (id: number) => {
    setChosen(id);
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-cube-card="${id}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" }),
    );
  };
  const card = data.cards.find((c) => c.id === chosen) ?? null;
  const ordered = [...groups.main, ...groups.extra];

  const exportCsv = async () => {
    const path = await save({
      defaultPath: `${summary.name.replace(/[<>:"/\\|?*]/g, "_")}.csv`,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!path) return;
    try {
      showNotice(t("cubes.csvSaved", { path: await commands.cubeExport(cubeKey, path) }));
    } catch (error) {
      fail(error);
    }
  };

  return (
    <Panel className={styles.detail} tutorial="cube-detail">
      <div className={styles.head}>
        {summary.coverCardId !== null && (
          <img className={styles.headCover} src={cardImageUrl(summary.coverCardId)} alt="" />
        )}
        <div className={styles.headText}>
          <h2>{summary.name}</h2>
          <p className={styles.description}>
            {summary.fixed
              ? t("cubes.fixedDescription", {
                  title: summary.fixed.title,
                  format: summary.fixed.format,
                })
              : summary.description || t("cubes.noDescription")}
          </p>
          <Rarities counts={summary.rarity} />
          <span className={styles.meta}>
            {t("cubes.counts", { count: summary.cards, main: summary.main, extra: summary.extra })}
          </span>
        </div>
        <div className={styles.headActions}>
          <Button onClick={() => setCloning(true)} data-tutorial="cube-clone">
            {t("cubes.clone")}
          </Button>
          <Button onClick={() => void exportCsv()}>{t("cubes.exportCsv")}</Button>
          {own && <Button onClick={() => setEditing(true)}>{t("cubes.edit")}</Button>}
          {own && (
            <Button variant="danger" onClick={() => setDeleting(true)}>
              {t("cubes.delete")}
            </Button>
          )}
        </div>
      </div>
      {(summary.unexportable > 0 || summary.withoutRarity > 0) && (
        <ul className={styles.warnings}>
          {summary.unexportable > 0 && (
            <li>{t("cubes.unexportable", { count: summary.unexportable })}</li>
          )}
          {summary.withoutRarity > 0 && (
            <li>{t("cubes.withoutRarity", { count: summary.withoutRarity })}</li>
          )}
        </ul>
      )}
      <CubeSearch
        own={own}
        cards={data.cards}
        onAdd={(id) => void act(() => commands.cubeAdd(cubeKey, [id]))}
        onSelect={select}
      />
      <p className={styles.hint}>{t(own ? "cubes.ownHint" : "cubes.fixedHint")}</p>
      {card && (
        <CardBar
          card={card}
          own={own}
          isCover={summary.coverCardId === card.id}
          onRarity={(rarity) =>
            void act(() => commands.raritySet(card.id, rarity), onRarityChanged)
          }
          onCover={() =>
            void act(() => commands.cubeUpdate(cubeKey, summary.name, summary.description, card.id))
          }
          onRemove={() => {
            setChosen(null);
            void act(() => commands.cubeRemove(cubeKey, [card.id]));
          }}
          onView={() =>
            useCardViewer.getState().show(
              ordered.map((c) => c.id),
              ordered.findIndex((c) => c.id === card.id),
            )
          }
        />
      )}
      <div className={styles.cards}>
        {(["main", "extra"] as const).map(
          (section) =>
            groups[section].length > 0 && (
              <section key={section} className={styles.section}>
                <h3>
                  {t(`cubes.sections.${section}`)} <span>{groups[section].length}</span>
                </h3>
                <ul className={styles.grid}>
                  {groups[section].map((c) => (
                    <li
                      key={c.id}
                      className={styles.tile}
                      data-changed={c.changed}
                      data-cube-card={c.id}
                    >
                      <CardTile
                        id={c.id}
                        name={cardName(c, cardsLanguage)}
                        rarity={c.rarity}
                        selected={c.id === chosen}
                        onClick={() => setChosen(c.id === chosen ? null : c.id)}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          useCardViewer.getState().show(
                            ordered.map((card) => card.id),
                            ordered.indexOf(c),
                          );
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ),
        )}
        {data.cards.length === 0 && <p className={styles.hint}>{t("cubes.empty")}</p>}
      </div>
      <PromptDialog
        open={cloning}
        title={t("cubes.cloneTitle")}
        label={t("cubes.name")}
        initial={t("cubes.copyOf", { name: summary.name }).slice(0, 60)}
        confirmLabel={t("cubes.clone")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setCloning(false)}
        onConfirm={(name) => {
          setCloning(false);
          commands.cubeClone(cubeKey, name).then(onCreated).catch(fail);
        }}
      />
      <CubeEditDialog
        open={editing}
        summary={summary}
        onCancel={() => setEditing(false)}
        onSave={(name, description) => {
          setEditing(false);
          void act(() => commands.cubeUpdate(cubeKey, name, description, summary.coverCardId));
        }}
      />
      <ConfirmDialog
        open={deleting}
        danger
        title={t("cubes.deleteTitle", { name: summary.name })}
        confirmLabel={t("cubes.delete")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setDeleting(false)}
        onConfirm={() => {
          setDeleting(false);
          commands.cubeDelete(cubeKey).then(onDeleted).catch(fail);
        }}
      >
        {t("cubes.deleteBody")}
      </ConfirmDialog>
    </Panel>
  );
}

function CardBar({
  card,
  own,
  isCover,
  onRarity,
  onCover,
  onRemove,
  onView,
}: {
  card: CubeCard;
  own: boolean;
  isCover: boolean;
  onRarity: (rarity: Rarity | null) => void;
  onCover: () => void;
  onRemove: () => void;
  onView: () => void;
}) {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const name = cardName(card, cardsLanguage);
  return (
    <div className={styles.bar} data-tutorial="cube-card">
      <button type="button" className={styles.barName} onClick={onView}>
        {name}
      </button>
      <RarityPicker
        name={name}
        rarity={card.rarity}
        masterDuel={card.masterDuel}
        changed={card.changed}
        onChange={onRarity}
      />
      {!card.exportable && <span className={styles.badge}>{t("cubes.notInMdpro")}</span>}
      {own && (
        <div className={styles.barActions}>
          <Button onClick={onCover} disabled={isCover}>
            {isCover ? t("cubes.isCover") : t("cubes.makeCover")}
          </Button>
          <Button onClick={onRemove}>{t("cubes.remove")}</Button>
        </div>
      )}
    </div>
  );
}

const MAX_FOUND = 20;

/**
 * Cards to find in a cube: in the user's own, any card of the catalog, which a click adds; in a
 * bundled one, only the cube's. A click on a card already in the cube shows it in the list below,
 * a right click opens it large.
 */
function CubeSearch({
  own,
  cards,
  onAdd,
  onSelect,
}: {
  own: boolean;
  cards: CubeCard[];
  onAdd: (id: number) => void;
  onSelect: (id: number) => void;
}) {
  const { t } = useTranslation();
  const cardsLanguage = useCardLanguage();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<CubeCard[]>([]);
  const inCube = useMemo(() => new Set(cards.map((card) => card.id)), [cards]);
  const text = query.trim();

  useEffect(() => {
    if (!own || text.length < 2) {
      setFound([]);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      commands
        .cubeCandidates(text)
        .then((cards) => current && setFound(cards))
        .catch(() => {});
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [own, text]);

  const local = useMemo(() => {
    const filter = normalizeText(text);
    if (own || filter.length < 2) return [];
    return cards
      .filter(
        (card) =>
          normalizeText(cardName(card, cardsLanguage)).includes(filter) ||
          normalizeText(card.nameEn).includes(filter),
      )
      .slice(0, MAX_FOUND);
  }, [own, cards, text, cardsLanguage]);
  const results = own ? found : local;

  return (
    <div className={styles.add} data-tutorial="cube-add">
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
        placeholder={own ? t("cubes.addPlaceholder") : t("cubes.findPlaceholder")}
        aria-label={own ? t("cubes.addPlaceholder") : t("cubes.findPlaceholder")}
        clearLabel={t("search.clearText")}
        value={query}
        onChange={setQuery}
      />
      {text.length >= 2 && !own && results.length === 0 && (
        <p className={styles.hint}>{t("cubes.notFound")}</p>
      )}
      {results.length > 0 && (
        <ul className={styles.found}>
          {results.map((card, index) => {
            const there = inCube.has(card.id);
            return (
              <li key={card.id}>
                <button
                  type="button"
                  className={styles.foundRow}
                  title={there ? t("cubes.showHint") : t("cubes.addHint")}
                  onClick={() => (there ? onSelect(card.id) : onAdd(card.id))}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    useCardViewer.getState().show(
                      results.map((result) => result.id),
                      index,
                    );
                  }}
                >
                  <RarityTab rarity={card.rarity} />
                  <span className={styles.foundName}>{cardName(card, cardsLanguage)}</span>
                </button>
                {own &&
                  (there ? (
                    <button
                      type="button"
                      className={styles.inCube}
                      title={t("cubes.showHint")}
                      onClick={() => onSelect(card.id)}
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        aria-hidden="true"
                      >
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                      {t("cubes.inCube")}
                    </button>
                  ) : (
                    <Button className={styles.foundAction} onClick={() => onAdd(card.id)}>
                      {t("cubes.add")}
                    </Button>
                  ))}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
