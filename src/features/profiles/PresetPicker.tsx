import { useTranslation } from "react-i18next";
import type { FormatPreset } from "../../shared/bindings/FormatPreset";
import styles from "./ProfilesScreen.module.css";

export const PRESETS: FormatPreset[] = ["edison", "goat", "unlimited"];

/** The banlist templates, as cards to pick one from. */
export function PresetPicker({
  name,
  legend,
  value,
  onChange,
}: {
  name: string;
  legend: string;
  value: FormatPreset;
  onChange: (preset: FormatPreset) => void;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className={styles.presets}>
      <legend>{legend}</legend>
      {PRESETS.map((option) => (
        <label key={option} className={styles.preset} data-checked={value === option}>
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            onChange={() => onChange(option)}
          />
          <span className={styles.presetName}>{t(`presets.${option}.name`)}</span>
          <span className={styles.meta}>{t(`presets.${option}.description`)}</span>
        </label>
      ))}
    </fieldset>
  );
}
