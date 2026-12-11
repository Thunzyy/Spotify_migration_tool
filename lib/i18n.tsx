import { loadJSON, saveJSON } from '@/lib/storage';
import { getLocales } from 'expo-localization';
import * as React from 'react';

export type Lang = 'en' | 'fr';

const en = {
  appName: 'Spotify Migration',
  setupTitle: 'Connect your Spotify app',
  setupApp: 'Create a Spotify app',
  setupRedirect: 'Add this Redirect URI to the app',
  setupUsers: 'Allow both accounts',
  setupUsersDetail: 'In User Management, add the Spotify email of both accounts.',
  openDashboard: 'Open the Dashboard',
  clientId: 'The app’s Client ID',
  clientIdPlaceholder: 'Paste your Client ID',
  clientIdInvalid: 'A Client ID has 32 letters and digits.',
  copy: 'Copy',
  copied: 'Copied',
  continue: 'Continue',
  changeClientId: 'Change',
  homeConnect: 'Connect both accounts',
  homeChoose: 'Choose what to copy',
  from: 'From',
  to: 'To',
  connect: 'Connect',
  disconnect: 'Disconnect',
  retry: 'Try again',
  change: 'Change',
  sourceEmpty: 'The account that has your music',
  destEmpty: 'The account that receives it',
  switchAccountHint: 'On Spotify, choose “Not you?”, then sign in with the other account.',
  sameAccount: 'Same account as “From”',
  refusedHint: 'Add this account in User Management, then try again.',
  toEmail: (n: number, email: string) => `${fmt(n)} items to ${email}`,
  doneWithFailures: (n: number) => (n === 1 ? 'Transfer complete, 1 item to check' : `Transfer complete, ${fmt(n)} items to check`),
  differentAccounts: 'Choose two different accounts.',
  pasteClientId: 'Paste your Client ID to continue.',
  playlistSplit: (tracks: number, follow: number) =>
    follow ? `${fmt(tracks)} songs + ${fmt(follow)} followed` : `${fmt(tracks)} songs`,
  nextConnect: (role: 'source' | 'dest'): string => (role === 'source' ? 'Connect the “From” account.' : 'Connect the “To” account.'),
  nextFix: (role: 'source' | 'dest'): string => (role === 'source' ? 'Fix the “From” account.' : 'Fix the “To” account.'),
  nextChange: 'Change the “To” account.',
  connectOther: 'Connect another account',
  setupAppDetail: 'Tick Web API in the form.',
  doneCount: (n: number) => `${fmt(n)} · Done`,
  refusedTitle: 'Account refused by Spotify',
  refusedBody: 'Add the account you just signed in with to User Management, then try again.',
  sessionExpired: 'The session expired. Connect again.',
  loginFailed: 'Spotify login failed. Try again.',
  networkError: 'Spotify did not respond. Check your connection and try again.',
  loadFailed: 'Not loaded',
  liked: 'Liked songs',
  playlists: 'Playlists',
  albums: 'Albums',
  shows: 'Podcasts',
  episodes: 'Saved episodes',
  artists: 'Followed artists',
  playlistsToCopy: 'Playlists to copy',
  selectAll: 'Select all',
  selectNone: 'Clear all',
  followed: 'Followed',
  nothingSelected: 'Select at least one thing to copy.',
  selectedItems: (n: number) => (n === 1 ? '1 item selected' : `${fmt(n)} selected`),
  review: 'See the summary',
  reviewTitle: 'Summary',
  playlistTracks: (n: number) => (n === 1 ? 'Songs from 1 playlist' : `Songs from ${fmt(n)} playlists`),
  followedPlaylists: 'Playlists to follow',
  outOf: (a: number, b: number) => `${fmt(a)} of ${fmt(b)}`,
  clientIdHint: 'In your app’s Settings.',
  remaining: (min: number) => (min <= 1 ? 'About 1 min left' : `About ${fmt(min)} min left`),
  total: 'Total',
  reviewFollowedNote: (n: number) =>
    n === 1 ? '1 playlist made by someone else will be followed, not copied.' : `${fmt(n)} playlists made by other people will be followed, not copied.`,
  reviewLocal: (n: number) => (n === 1 ? '1 local file will not be copied.' : `${fmt(n)} local files will not be copied.`),
  start: 'Start transfer',
  back: 'Back',
  running: 'Transferring',
  stoppedTitle: 'Transfer paused',
  stopping: 'Pausing after the current request.',
  runAccounts: 'Connect the accounts of this transfer to resume it.',
  runLimit: 'Spotify is limiting requests. Resume in a few minutes.',
  keepOpen: 'Keep this page open.',
  connectBoth: 'Connect both accounts.',
  connected: (n: number) => `${fmt(n)} of 2 accounts connected`,
  toFollow: 'Will be followed',
  toCopy: (n: number) => `${fmt(n)} to copy`,
  waitSpotify: (min: number) => `Spotify asks to wait ${fmt(min)} min before going on.`,
  pause: 'Pause',
  resume: 'Resume',
  done: 'Done',
  activityTitle: 'Activity',
  actAdded: 'Added',
  actAlready: 'Already there',
  actFailed: 'Not transferred',
  actStepDone: 'Finished',
  actTracks: (n: number) => (n === 1 ? '1 song added' : `${fmt(n)} songs added`),
  doneTitle: 'Transfer complete',
  statAdded: 'Added',
  statAlready: 'Already there',
  statFailed: 'Not transferred',
  notTransferred: 'Not transferred',
  refusedItem: 'Refused by Spotify',
  notFoundItem: 'Not found on Spotify',
  unavailableItem: 'Not available for this account',
  serverItem: 'Spotify did not answer',
  toReview: (n: number) => `${fmt(n)} to check`,
  canRetry: 'Can be retried',
  localSkipped: (n: number) => (n === 1 ? '1 local file was not copied.' : `${fmt(n)} local files were not copied.`),
  outOfItems: (done: number, total: number) => `${fmt(done)} of ${fmt(total)} items`,
  stepStopped: 'Spotify stopped responding',
  retryFailed: (n: number) => (n === 1 ? 'Retry 1 item' : `Retry ${fmt(n)} items`),
  newTransfer: 'New transfer',
  openSpotify: 'Open Spotify',
  interrupted: (done: number, total: number) => `A transfer stopped at ${fmt(done)} of ${fmt(total)}.`,
  discard: 'Discard',
  loading: 'Loading',
  language: 'Language',
};

export type Dict = typeof en;

const fr: Dict = {
  appName: 'Spotify Migration',
  setupTitle: 'Relie ton app Spotify',
  setupApp: 'Crée une app Spotify',
  setupRedirect: 'Ajoute cette Redirect URI à l’app',
  setupUsers: 'Autorise les deux comptes',
  setupUsersDetail: 'Dans User Management, ajoute l’e-mail Spotify des deux comptes.',
  openDashboard: 'Ouvrir le Dashboard',
  clientId: 'Client ID de l’app',
  clientIdPlaceholder: 'Colle ton Client ID',
  clientIdInvalid: 'Un Client ID compte 32 lettres et chiffres.',
  copy: 'Copier',
  copied: 'Copié',
  continue: 'Continuer',
  changeClientId: 'Modifier',
  homeConnect: 'Connecte tes deux comptes',
  homeChoose: 'Choisis quoi copier',
  from: 'Depuis',
  to: 'Vers',
  connect: 'Connecter',
  disconnect: 'Déconnecter',
  retry: 'Réessayer',
  change: 'Changer',
  sourceEmpty: 'Le compte qui a ta musique',
  destEmpty: 'Le compte qui la reçoit',
  switchAccountHint: 'Sur Spotify, choisis « Ce n’est pas vous ? » puis connecte l’autre compte.',
  sameAccount: 'Même compte que « Depuis »',
  refusedHint: 'Ajoute ce compte dans User Management, puis réessaie.',
  toEmail: (n, email) => `${fmt(n)} éléments vers ${email}`,
  doneWithFailures: (n) => (n === 1 ? 'Transfert terminé, 1 élément à revoir' : `Transfert terminé, ${fmt(n)} éléments à revoir`),
  differentAccounts: 'Choisis deux comptes différents.',
  pasteClientId: 'Colle ton Client ID pour continuer.',
  playlistSplit: (tracks, follow) =>
    follow ? `${fmt(tracks)} titres + ${fmt(follow)} suivies` : `${fmt(tracks)} titres`,
  nextConnect: (role) => (role === 'source' ? 'Connecte le compte « Depuis ».' : 'Connecte le compte « Vers ».'),
  nextFix: (role) => (role === 'source' ? 'Corrige le compte « Depuis ».' : 'Corrige le compte « Vers ».'),
  nextChange: 'Change le compte « Vers ».',
  connectOther: 'Connecter un autre compte',
  setupAppDetail: 'Coche Web API dans le formulaire.',
  doneCount: (n) => `${fmt(n)} · Terminé`,
  refusedTitle: 'Compte refusé par Spotify',
  refusedBody: 'Ajoute le compte avec lequel tu viens de te connecter dans User Management, puis réessaie.',
  sessionExpired: 'La session a expiré. Reconnecte le compte.',
  loginFailed: 'La connexion à Spotify a échoué. Réessaie.',
  networkError: 'Spotify ne répond pas. Vérifie ta connexion et réessaie.',
  loadFailed: 'Non chargé',
  liked: 'Titres likés',
  playlists: 'Playlists',
  albums: 'Albums',
  shows: 'Podcasts',
  episodes: 'Épisodes enregistrés',
  artists: 'Artistes suivis',
  playlistsToCopy: 'Playlists à copier',
  selectAll: 'Tout sélectionner',
  selectNone: 'Tout désélectionner',
  followed: 'Suivie',
  nothingSelected: 'Choisis au moins un élément à copier.',
  selectedItems: (n) => (n === 1 ? '1 élément sélectionné' : `${fmt(n)} sélectionnés`),
  review: 'Voir le récapitulatif',
  reviewTitle: 'Récapitulatif',
  playlistTracks: (n) => (n === 1 ? 'Titres de 1 playlist' : `Titres de ${fmt(n)} playlists`),
  followedPlaylists: 'Playlists à suivre',
  outOf: (a, b) => `${fmt(a)} sur ${fmt(b)}`,
  clientIdHint: 'Dans les Settings de ton app.',
  remaining: (min) => (min <= 1 ? 'Environ 1 min restante' : `Environ ${fmt(min)} min restantes`),
  total: 'Total',
  reviewFollowedNote: (n) =>
    n === 1 ? '1 playlist d’un autre utilisateur sera suivie, pas copiée.' : `${fmt(n)} playlists d’autres utilisateurs seront suivies, pas copiées.`,
  reviewLocal: (n) => (n === 1 ? '1 fichier local ne sera pas copié.' : `${fmt(n)} fichiers locaux ne seront pas copiés.`),
  start: 'Lancer le transfert',
  back: 'Retour',
  running: 'Transfert en cours',
  stoppedTitle: 'Transfert en pause',
  stopping: 'Pause après la requête en cours.',
  runAccounts: 'Connecte les comptes de ce transfert pour le reprendre.',
  runLimit: 'Spotify limite les requêtes. Reprends dans quelques minutes.',
  keepOpen: 'Garde cette page ouverte.',
  connectBoth: 'Connecte les deux comptes.',
  connected: (n) => `${fmt(n)} sur 2 comptes connectés`,
  toFollow: 'Sera suivie',
  toCopy: (n) => `${fmt(n)} à copier`,
  waitSpotify: (min) => `Spotify demande d’attendre ${fmt(min)} min avant de continuer.`,
  pause: 'Pause',
  resume: 'Reprendre',
  done: 'Terminé',
  activityTitle: 'Activité',
  actAdded: 'Ajouté',
  actAlready: 'Déjà présent',
  actFailed: 'Non transféré',
  actStepDone: 'Terminé',
  actTracks: (n) => (n === 1 ? '1 titre ajouté' : `${fmt(n)} titres ajoutés`),
  doneTitle: 'Transfert terminé',
  statAdded: 'Ajoutés',
  statAlready: 'Déjà présents',
  statFailed: 'Non transférés',
  notTransferred: 'Non transférés',
  refusedItem: 'Refusé par Spotify',
  notFoundItem: 'Introuvable sur Spotify',
  unavailableItem: 'Indisponible pour ce compte',
  serverItem: 'Spotify n’a pas répondu',
  toReview: (n) => `${fmt(n)} à revoir`,
  canRetry: 'Réessayable',
  localSkipped: (n) => (n === 1 ? '1 fichier local n’a pas été copié.' : `${fmt(n)} fichiers locaux n’ont pas été copiés.`),
  outOfItems: (done, total) => `${fmt(done)} sur ${fmt(total)} éléments`,
  stepStopped: 'Spotify a cessé de répondre',
  retryFailed: (n) => (n === 1 ? 'Réessayer 1 élément' : `Réessayer les ${fmt(n)} éléments`),
  newTransfer: 'Nouveau transfert',
  openSpotify: 'Ouvrir Spotify',
  interrupted: (done, total) => `Un transfert s’est arrêté à ${fmt(done)} sur ${fmt(total)}.`,
  discard: 'Abandonner',
  loading: 'Chargement',
  language: 'Langue',
};

const DICTS: Record<Lang, Dict> = { en, fr };

let currentLang: Lang = 'en';

export function fmt(n: number): string {
  return new Intl.NumberFormat(currentLang === 'fr' ? 'fr-FR' : 'en-US').format(n);
}

function systemLang(): Lang {
  return getLocales()[0]?.languageCode === 'fr' ? 'fr' : 'en';
}

type I18n = { t: Dict; lang: Lang; setLang: (l: Lang) => void };
const I18nContext = React.createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = React.useState<Lang>(systemLang);
  currentLang = lang;

  React.useEffect(() => {
    loadJSON<Lang>('lang').then((saved) => saved && setLangState(saved));
  }, []);

  const value = React.useMemo<I18n>(
    () => ({
      t: DICTS[lang],
      lang,
      setLang: (l) => {
        setLangState(l);
        saveJSON('lang', l);
      },
    }),
    [lang]
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = React.useContext(I18nContext);
  if (!ctx) throw new Error('useI18n outside I18nProvider');
  return ctx;
}
