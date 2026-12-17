import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { fmt, useI18n } from '@/lib/i18n';
import {
  defaultBatches,
  estimateRequests,
  LIBRARY_LIMIT,
  PLAYLIST_ADD_BATCH,
  validBatches,
  type BatchOptions,
} from '@/lib/transfer/batches';
import type { TransferPlan } from '@/lib/transfer/plan';
import type { Progress } from '@/lib/transfer/runner';

type Props = {
  value: BatchOptions;
  onChange: (value: BatchOptions) => void;
  plan?: TransferPlan;
  progress?: Progress;
};

export function BatchControls({ value, onChange, plan, progress }: Props) {
  const fr = useI18n().lang === 'fr';
  const title = plan
    ? fr
      ? 'Mode de transfert'
      : 'Transfer mode'
    : fr
      ? 'Mode des nouveaux transferts'
      : 'Default transfer mode';
  const modes = {
    ordered: fr ? 'Dans l’ordre' : 'In order',
    maximum: fr ? 'Lots maximum' : 'Max batches',
    custom: fr ? 'Personnalisé' : 'Custom',
  };
  const valid = validBatches(value);
  const estimate = valid && plan ? estimateRequests(plan, value, progress) : null;
  const ordered = value.mode === 'ordered';
  const single = ordered || (value.mode === 'custom' && value.library === 1);
  const explanation =
    !plan || plan.steps.some((step) => step.kind !== 'playlist-copy')
      ? single && !ordered
        ? fr
          ? 'Un ajout par requête préserve l’ordre de la bibliothèque et consomme plus de quota.'
          : 'Saving one item per request keeps library order and uses more quota.'
        : single
          ? fr
            ? 'Les titres sont ajoutés du plus ancien au plus récent. Si Spotify refuse les dates d’origine, chaque titre demande une écriture.'
            : 'Songs are saved oldest first. If Spotify rejects the original dates, each song needs a separate write.'
          : fr
            ? 'Regrouper les ajouts économise le quota Spotify. L’ordre des titres likés peut changer dans chaque lot.'
            : 'Grouping saves uses fewer Spotify requests. Liked songs may change order within each batch.'
      : fr
        ? 'Les grands lots réduisent les requêtes nécessaires pour remplir une playlist.'
        : 'Larger batches need fewer requests to fill a playlist.';
  function field(key: 'library' | 'playlist', label: string, limit: number) {
    const invalid = value[key] < 1 || value[key] > limit;
    return (
      <div className="min-w-[130px] flex-1 gap-1">
        <Text className="text-sm font-medium">
          {label} · 1–{limit}
        </Text>
        <Input
          aria-label={label}
          aria-invalid={invalid}
          inputMode="numeric"
          value={value[key] ? String(value[key]) : ''}
          onChange={({ target: { value: text } }) => {
            if (/^\d{0,4}$/.test(text)) onChange({ ...value, [key]: Number(text) });
          }}
        />
      </div>
    );
  }
  return (
    <div className="w-full gap-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <Text className="font-semibold">{title}</Text>
      <div className="flex-row flex-wrap gap-2" role="radiogroup" aria-label={title}>
        {(Object.keys(modes) as BatchOptions['mode'][]).map((mode) => {
          const selected = value.mode === mode;
          return (
            <Button
              key={mode}
              role="radio"
              aria-checked={selected}
              variant={selected ? 'secondary' : 'outline'}
              className={'h-11 grow px-3 ' + (selected ? 'border-2 border-primary/70' : '')}
              onClick={() => onChange({ ...(valid ? value : defaultBatches), mode })}>
              <Text className={selected ? 'font-bold' : 'font-normal text-muted-foreground'}>
                {modes[mode]}
              </Text>
            </Button>
          );
        })}
      </div>
      {value.mode === 'custom' ? (
        <div className="gap-2">
          <Text className="text-sm">{fr ? 'Éléments par requête' : 'Items per request'}</Text>
          <div className="flex-row flex-wrap gap-3">
            {field('library', fr ? 'Bibliothèque' : 'Library', LIBRARY_LIMIT)}
            {field('playlist', 'Playlists', PLAYLIST_ADD_BATCH)}
          </div>
          {!valid ? (
            <Text role="alert" className="text-sm text-destructive">
              {fr
                ? 'Choisis un nombre entier dans chaque plage.'
                : 'Enter a whole number within each range.'}
            </Text>
          ) : null}
        </div>
      ) : null}
      <div className="gap-1">
        <Text className="text-sm text-muted-foreground">{explanation}</Text>
        <Text className="text-sm text-muted-foreground">
          {value.mode === 'maximum'
            ? fr
              ? 'Jusqu’à 40 éléments de bibliothèque et 100 titres par requête de playlist. '
              : 'Up to 40 library items or 100 playlist tracks per request. '
            : ''}
          {fr
            ? 'Les playlists gardent leur ordre, même par lots.'
            : 'Playlist tracks stay in order even in batches.'}
        </Text>
      </div>
      {estimate ? (
        <div className="gap-1 border-t border-border pt-3" aria-live="polite">
          <Text className="text-sm font-semibold tabular-nums">
            {fr ? 'Estimation · ' : 'Estimate · '}
            {fmt(estimate.writes)}
            {fr
              ? estimate.writes === 1
                ? ' écriture'
                : ' écritures'
              : estimate.writes === 1
                ? ' write'
                : ' writes'}
            {estimate.checks > 0
              ? ' + ' +
                fmt(estimate.checks) +
                (fr
                  ? estimate.checks === 1
                    ? ' vérification de doublons'
                    : ' vérifications de doublons'
                  : estimate.checks === 1
                    ? ' duplicate check'
                    : ' duplicate checks')
              : ''}
          </Text>
          <Text className="text-[13px] text-muted-foreground">
            {estimate.writes < estimate.ordered
              ? fr
                ? 'En mode ordonné, environ ' + fmt(estimate.ordered) + ' écritures. '
                : 'In order takes about ' + fmt(estimate.ordered) + ' writes. '
              : ''}
            {fr
              ? 'Estimation sans doublons ni dates d’origine, hors lecture de la source et nouvelles tentatives.'
              : 'Assumes no duplicates or original dates. Source reads and retries are extra.'}
          </Text>
        </div>
      ) : null}
    </div>
  );
}
