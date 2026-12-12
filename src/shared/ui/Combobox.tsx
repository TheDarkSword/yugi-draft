import { type KeyboardEvent, useId, useState } from "react";
import { normalizeText } from "../format";
import styles from "./controls.module.css";

const SHOWN = 8;

type Props = {
  options: string[];
  label: string;
  placeholder: string;
  onPick: (value: string) => void;
};

/** Free text with suggestions from `options`; picking one clears the field. */
export function Combobox({ options, label, placeholder, onPick }: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const query = normalizeText(text);
  const matches = query
    ? options.filter((o) => normalizeText(o).includes(query)).slice(0, SHOWN)
    : [];
  const open = matches.length > 0;

  const pick = (value: string | undefined) => {
    if (value) onPick(value);
    setText("");
    setActive(0);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") setActive((i) => Math.min(matches.length - 1, i + 1));
    else if (event.key === "ArrowUp") setActive((i) => Math.max(0, i - 1));
    else if (event.key === "Enter") pick(matches[active]);
    else if (event.key === "Escape") setText("");
    else return;
    event.preventDefault();
  };

  return (
    <div className={styles.combobox}>
      <div className={styles.textField}>
        <input
          type="text"
          className={styles.textInput}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={open ? `${id}-${active}` : undefined}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKey}
        />
      </div>
      {open && (
        <div id={`${id}-list`} role="listbox" aria-label={label} className={styles.listbox}>
          {matches.map((option, index) => (
            <div
              key={option}
              id={`${id}-${index}`}
              role="option"
              tabIndex={-1}
              className={styles.option}
              aria-selected={index === active}
              data-active={index === active}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(option)}
              onKeyDown={onKey}
            >
              {option}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
