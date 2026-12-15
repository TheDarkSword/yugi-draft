import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore } from "../../app/appStore";
import { commands } from "../../shared/api/commands";
import type { Profile } from "../../shared/bindings/Profile";
import type { ProfileKind } from "../../shared/bindings/ProfileKind";
import { formatDate } from "../../shared/format";
import { useAsync } from "../../shared/hooks/useAsync";
import { Button } from "../../shared/ui/Button";
import { Choices } from "../../shared/ui/Choices";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { ErrorMessage } from "../../shared/ui/ErrorMessage";
import { Panel } from "../../shared/ui/Panel";
import { BanlistPanel } from "./BanlistPanel";
import { BanlistPicker } from "./BanlistPicker";
import { EDISON, formatName } from "./banlists";
import { DraftProfilePanel } from "./DraftProfilePanel";
import styles from "./ProfilesScreen.module.css";

export function ProfilesScreen({ firstProfile }: { firstProfile: boolean }) {
  const { t } = useTranslation();
  const profiles = useAsync(() => commands.profilesList(), []);
  const refreshApp = useAppStore((state) => state.refresh);
  const navigate = useAppStore((state) => state.navigate);
  const [error, setError] = useState<unknown>();

  const run = async (action: () => Promise<unknown>) => {
    try {
      setError(undefined);
      await action();
      profiles.reload();
      await refreshApp();
    } catch (reason) {
      setError(reason);
    }
  };

  const list = profiles.data ?? [];
  const current = list.filter((p) => !p.archived);
  const archived = list.filter((p) => p.archived);
  const active = current.find((p) => p.active);
  const activeId = active?.id;

  if (firstProfile) {
    return (
      <div className={styles.welcome}>
        <ErrorMessage error={error} />
        <CreateProfile
          first
          onCreate={(name, kind, banlist) =>
            run(async () => {
              await commands.profileCreate(name, kind, banlist);
              navigate(kind === "draft" ? "draft" : "collection");
            })
          }
        />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.side}>
        <Panel title={t("profiles.title")} tutorial="profiles">
          <ErrorMessage error={profiles.error ?? error} />
          <ul className={styles.list}>
            {current.map((profile) => (
              <ProfileRow
                key={profile.id}
                profile={profile}
                onOpen={() =>
                  run(async () => {
                    await commands.profileActivate(profile.id);
                    navigate(profile.kind === "draft" ? "draft" : "collection");
                  })
                }
                onRename={(name) => run(() => commands.profileRename(profile.id, name))}
                onArchive={() => run(() => commands.profileSetArchived(profile.id, true))}
              />
            ))}
          </ul>
          {archived.length > 0 && (
            <div className={styles.archived}>
              <h3>{t("profiles.archived")}</h3>
              <ul className={styles.list}>
                {archived.map((profile) => (
                  <ArchivedRow
                    key={profile.id}
                    profile={profile}
                    onRestore={() => run(() => commands.profileSetArchived(profile.id, false))}
                    onDelete={() => run(() => commands.profileDelete(profile.id))}
                  />
                ))}
              </ul>
            </div>
          )}
        </Panel>
        <CreateProfile
          first={false}
          onCreate={(name, kind, banlist) =>
            run(async () => {
              await commands.profileCreate(name, kind, banlist);
              navigate(kind === "draft" ? "draft" : "collection");
            })
          }
        />
      </div>
      {active?.kind === "progression" && (
        <BanlistPanel key={activeId} onTemplateChanged={profiles.reload} />
      )}
      {active?.kind === "draft" && <DraftProfilePanel key={activeId} profile={active} />}
    </div>
  );
}

function ProfileRow({
  profile,
  onOpen,
  onRename,
  onArchive,
}: {
  profile: Profile;
  onOpen: () => void;
  onRename: (name: string) => void;
  onArchive: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(profile.name);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setEditing(false);
    if (name.trim() && name.trim() !== profile.name) onRename(name);
  };

  return (
    <li className={styles.row} data-active={profile.active}>
      <div className={styles.rowMain}>
        {editing ? (
          <form onSubmit={submit} className={styles.rename}>
            <input
              aria-label={t("profiles.name")}
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
            />
            <Button type="submit" variant="primary">
              {t("common.save")}
            </Button>
          </form>
        ) : (
          <span className={styles.name}>
            {profile.name}
            {profile.active && <span className={styles.badge}>{t("profiles.inUse")}</span>}
          </span>
        )}
        <span className={styles.meta}>
          {profile.kind === "draft"
            ? t("profiles.draftMeta", {
                count: profile.drafts,
                decks: profile.decks,
                date: formatDate(profile.lastUsedAt, i18n.language),
              })
            : t("profiles.meta", {
                banlist: profile.banlist
                  ? t("profiles.banlistNamed", {
                      name: formatName(profile.banlist, i18n.language, t),
                    })
                  : t("banlists.none"),
                episode: profile.episodes,
                cards: profile.cards,
                decks: profile.decks,
                date: formatDate(profile.lastUsedAt, i18n.language),
              })}
        </span>
      </div>
      <div className={styles.actions}>
        {!profile.active && (
          <Button variant="primary" onClick={onOpen}>
            {t("profiles.open")}
          </Button>
        )}
        <Button variant="ghost" onClick={() => setEditing(!editing)}>
          {t("profiles.rename")}
        </Button>
        <Button variant="ghost" onClick={onArchive}>
          {t("profiles.archive")}
        </Button>
      </div>
    </li>
  );
}

function ArchivedRow({
  profile,
  onRestore,
  onDelete,
}: {
  profile: Profile;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  return (
    <li className={styles.row}>
      <div className={styles.rowMain}>
        <span className={styles.name}>{profile.name}</span>
        <span className={styles.meta}>
          {t("profiles.archivedMeta", { episode: profile.episodes, cards: profile.cards })}
        </span>
      </div>
      <div className={styles.actions}>
        <Button onClick={onRestore}>{t("profiles.restore")}</Button>
        <Button variant="danger" onClick={() => setConfirming(true)}>
          {t("profiles.delete")}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        danger
        title={t("profiles.deleteTitle", { name: profile.name })}
        confirmLabel={t("profiles.deleteConfirm")}
        cancelLabel={t("common.cancel")}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onDelete();
        }}
      >
        {t("profiles.deleteBody", { cards: profile.cards, decks: profile.decks })}
      </ConfirmDialog>
    </li>
  );
}

function CreateProfile({
  first,
  onCreate,
}: {
  first: boolean;
  onCreate: (name: string, kind: ProfileKind, banlist: string | null) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ProfileKind>("progression");
  const [banlist, setBanlist] = useState<string | null>(EDISON);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) onCreate(name, kind, kind === "draft" ? null : banlist);
  };

  return (
    <Panel title={first ? t("profiles.firstTitle") : t("profiles.newTitle")} tutorial="profile-new">
      {first && <p className={styles.intro}>{t("profiles.firstIntro")}</p>}
      <form className={styles.form} onSubmit={submit}>
        <label className={styles.field}>
          <span>{t(kind === "draft" ? "profiles.draftName" : "profiles.name")}</span>
          <input
            value={name}
            maxLength={60}
            placeholder={t(
              kind === "draft" ? "profiles.draftPlaceholder" : "profiles.namePlaceholder",
            )}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <Choices<ProfileKind>
          name="profile-kind"
          legend={t("profiles.kind")}
          tutorial="profile-kind"
          columns={2}
          value={kind}
          options={(["progression", "draft"] as const).map((value) => ({
            value,
            label: t(`profiles.kinds.${value}`),
            hint: t(`profiles.kindHints.${value}`),
          }))}
          onChange={setKind}
        />
        {kind === "progression" ? (
          <>
            <BanlistPicker
              name="banlist"
              legend={t("profiles.banlist")}
              value={banlist}
              onChange={setBanlist}
            />
            <p className={styles.meta}>{t("profiles.banlistCopy")}</p>
          </>
        ) : (
          <p className={styles.meta}>{t("profiles.draftIntro")}</p>
        )}
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          {t("profiles.create")}
        </Button>
      </form>
    </Panel>
  );
}
