import { open, save } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands, errorPayload } from "../../shared/api/commands";
import type { CubeChoice } from "../../shared/bindings/CubeChoice";
import type { CubeSummary } from "../../shared/bindings/CubeSummary";
import type { PackagePreview } from "../../shared/bindings/PackagePreview";
import type { RarityChoice } from "../../shared/bindings/RarityChoice";
import { Button } from "../../shared/ui/Button";
import { Checkbox } from "../../shared/ui/Checkbox";
import { Choices } from "../../shared/ui/Choices";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { Select } from "../../shared/ui/Select";
import styles from "./Package.module.css";

const FILTERS = [{ name: "Yugi-Draft", extensions: ["yugidraft"] }];

type Incoming = { path: string; preview: PackagePreview };

/** Export and import of a Yugi-Draft package: cubes, the profile's rarities and its rules. */
export function PackageButtons({
  cubes,
  rarities,
  onImported,
}: {
  cubes: CubeSummary[];
  rarities: number;
  onImported: () => void;
}) {
  const { t } = useTranslation();
  const showNotice = useAppStore((state) => state.showNotice);
  const own = cubes.filter((cube) => cube.fixed === null);
  const [exporting, setExporting] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [withRarities, setWithRarities] = useState(true);
  const [withRules, setWithRules] = useState(true);
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [cubeChoices, setCubeChoices] = useState<CubeChoice[]>([]);
  const [rarityChoice, setRarityChoice] = useState<RarityChoice>("merge");
  const [takeRules, setTakeRules] = useState(true);

  const fail = (error: unknown) => {
    const { kind, message } = errorPayload(error);
    showNotice(t(`errors.${kind}`, { message }));
  };

  const startExport = () => {
    setChosen(own.map((cube) => cube.key));
    setWithRarities(rarities > 0);
    setWithRules(true);
    setExporting(true);
  };

  const finishExport = async () => {
    setExporting(false);
    const path = await save({ defaultPath: "yugi-draft.yugidraft", filters: FILTERS });
    if (!path) return;
    try {
      const written = await commands.packageExport(path, chosen, withRarities, withRules);
      showNotice(t("package.saved", { path: written }));
    } catch (error) {
      fail(error);
    }
  };

  const startImport = async () => {
    const path = await open({ multiple: false, directory: false, filters: FILTERS });
    if (typeof path !== "string") return;
    try {
      const preview = await commands.packagePreview(path);
      setCubeChoices(preview.cubes.map(() => "copy"));
      setRarityChoice("merge");
      setTakeRules(preview.rules !== null);
      setIncoming({ path, preview });
    } catch (error) {
      fail(error);
    }
  };

  const finishImport = async () => {
    const current = incoming;
    setIncoming(null);
    if (!current) return;
    try {
      await commands.packageImport(current.path, {
        cubes: cubeChoices,
        rarities: current.preview.rarities ? rarityChoice : "skip",
        rules: takeRules && current.preview.rules !== null,
      });
      showNotice(t("package.imported"));
      onImported();
    } catch (error) {
      fail(error);
    }
  };

  const nothingToExport = chosen.length === 0 && !withRarities && !withRules;
  const preview = incoming?.preview;

  return (
    <>
      <div className={styles.buttons} data-tutorial="package">
        <Button onClick={startExport}>{t("package.export")}</Button>
        <Button onClick={() => void startImport()}>{t("package.import")}</Button>
      </div>
      <ConfirmDialog
        open={exporting}
        wide
        title={t("package.exportTitle")}
        confirmLabel={t("package.exportConfirm")}
        cancelLabel={t("common.cancel")}
        canConfirm={!nothingToExport}
        onCancel={() => setExporting(false)}
        onConfirm={() => void finishExport()}
      >
        <p className={styles.text}>{t("package.exportBody")}</p>
        <fieldset className={styles.group}>
          <legend>{t("package.cubes")}</legend>
          {own.length === 0 && <p className={styles.note}>{t("package.noCubes")}</p>}
          {own.map((cube) => (
            <Checkbox
              key={cube.key}
              checked={chosen.includes(cube.key)}
              onChange={(on) =>
                setChosen(on ? [...chosen, cube.key] : chosen.filter((key) => key !== cube.key))
              }
            >
              {t("package.cubeLine", { name: cube.name, count: cube.cards })}
            </Checkbox>
          ))}
        </fieldset>
        <fieldset className={styles.group}>
          <legend>{t("package.profile")}</legend>
          <Checkbox checked={withRarities} onChange={setWithRarities}>
            {t("package.rarities", { count: rarities })}
          </Checkbox>
          <Checkbox checked={withRules} onChange={setWithRules}>
            {t("package.rules")}
          </Checkbox>
        </fieldset>
      </ConfirmDialog>
      <ConfirmDialog
        open={incoming !== null}
        wide
        title={t("package.importTitle")}
        confirmLabel={t("package.importConfirm")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setIncoming(null)}
        onConfirm={() => void finishImport()}
      >
        {preview && (
          <>
            <p className={styles.text}>{t("package.importBody")}</p>
            {preview.cubes.length > 0 && (
              <fieldset className={styles.group}>
                <legend>{t("package.cubes")}</legend>
                {preview.cubes.map((cube) => (
                  <div key={cube.index} className={styles.choice}>
                    <span>
                      {t("package.cubeLine", { name: cube.name, count: cube.cards })}
                      {cube.clash && <em className={styles.clash}>{t("package.clash")}</em>}
                    </span>
                    <Select<CubeChoice>
                      chip
                      label={t("package.cubeChoice", { name: cube.name })}
                      value={cubeChoices[cube.index] ?? "copy"}
                      options={(cube.clash
                        ? (["copy", "replace", "skip"] as const)
                        : (["copy", "skip"] as const)
                      ).map((value) => ({
                        value,
                        label: t(`package.cubeChoices.${cube.clash ? value : `${value}New`}`),
                      }))}
                      onChange={(value) =>
                        setCubeChoices(cubeChoices.map((c, i) => (i === cube.index ? value : c)))
                      }
                    />
                  </div>
                ))}
              </fieldset>
            )}
            {preview.rarities && (
              <Choices<RarityChoice>
                name="package-rarities"
                legend={t("package.raritiesTitle")}
                value={rarityChoice}
                options={(["merge", "replace", "skip"] as const).map((value) => ({
                  value,
                  label: t(`package.rarityChoices.${value}`),
                  hint: t(`package.rarityHints.${value}`, {
                    count: preview.rarities?.cards ?? 0,
                    clashes: preview.rarities?.clashes ?? 0,
                  }),
                }))}
                onChange={setRarityChoice}
              />
            )}
            {preview.rules && (
              <fieldset className={styles.group}>
                <legend>{t("package.rulesTitle")}</legend>
                <Checkbox checked={takeRules} onChange={setTakeRules}>
                  {t("package.takeRules")}
                </Checkbox>
              </fieldset>
            )}
            <p className={styles.note}>{t("package.backup")}</p>
          </>
        )}
      </ConfirmDialog>
    </>
  );
}
