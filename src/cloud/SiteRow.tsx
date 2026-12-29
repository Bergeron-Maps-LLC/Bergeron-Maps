import { useTr } from '../i18n/appText';
import { MoreMenu } from '../ui/MoreMenu';
import { publicSiteLink } from './PublicSitePage';
import { RenameForm } from './rename';
import { LinkEditForm } from './TeamPanels';
import { shortLink, siteLink, type Site } from './teamAccess';

/**
 * One site on the Sites and people page (TeamPage.tsx): its name and link on the left, its join code,
 * Copy link and the More menu (public link, rename, edit link, new code) on the right. The page owns the state;
 * this row only shows it and reports what was pressed.
 */
export function SiteRow({
  site: s,
  otherNames,
  code,
  publicId,
  full,
  renaming,
  setRenaming,
  onRenamed,
  linkDraft,
  setLinkDraft,
  onSaveLink,
  onCopy,
  onNewCode,
}: {
  site: Site;
  /** The company's other site names, so a rename can't take one of them. */
  otherNames: string[];
  /** The employee join code, once loaded. */
  code?: string;
  /** The public map id when the site has a public, live map: only then is there a public link to copy. */
  publicId?: string;
  /** Account leads and regional managers can rename the site and edit its link. */
  full: boolean;
  renaming: boolean;
  setRenaming: (on: boolean) => void;
  onRenamed: (name: string) => void;
  /** The link name being edited, or null when the link isn't being edited. */
  linkDraft: string | null;
  setLinkDraft: (value: string | null) => void;
  onSaveLink: () => void;
  onCopy: (text: string, copied: string) => void;
  onNewCode: () => void;
}) {
  const t = useTr();
  return (
    <li data-testid={`team-site-${s.name}`}>
      <span className="site-name">
        {renaming ? (
          <RenameForm
            kind="site"
            id={s.id}
            current={s.name}
            others={otherNames}
            onCancel={() => setRenaming(false)}
            onDone={onRenamed}
          />
        ) : (
          <strong>{s.name}</strong>
        )}
        {s.address && <span className="muted small">{s.address}</span>}
        {linkDraft !== null ? (
          <LinkEditForm
            value={linkDraft}
            onChange={setLinkDraft}
            onSave={onSaveLink}
            onCancel={() => setLinkDraft(null)}
          />
        ) : (
          <span className="muted small site-url">{shortLink(siteLink(s.slug))}</span>
        )}
      </span>
      <span className="site-actions">
        {code && (
          <span className="code-chip" title={t('Employee join code')}>
            {code}
          </span>
        )}
        <button className="btn small" onClick={() => onCopy(siteLink(s.slug), t('Site link copied.'))}>
          {t('Copy link')}
        </button>
        <MoreMenu
          label={t('More for {name}', { name: s.name })}
          testId={`more-site-${s.name}`}
          items={[
            ...(publicId
              ? [
                  {
                    label: t('Copy public link'),
                    onClick: () => onCopy(publicSiteLink(s.slug, publicId), t('Public link copied.')),
                    title: t('Opens this site’s public maps without signing in.'),
                    testId: `public-link-${s.name}`,
                  },
                ]
              : []),
            ...(full && !renaming
              ? [{ label: t('Rename'), onClick: () => setRenaming(true), testId: `rename-${s.name}` }]
              : []),
            ...(full && linkDraft === null
              ? [{ label: t('Edit link'), onClick: () => setLinkDraft(s.slug), testId: `edit-link-${s.name}` }]
              : []),
            ...(code ? [{ label: t('New join code'), onClick: onNewCode, testId: `new-code-${s.name}` }] : []),
          ]}
        />
      </span>
    </li>
  );
}
