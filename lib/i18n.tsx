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
  setupUsersDetail: 'In User Management, add the Spotify email of both accounts.',
  openDashboard: 'Open the Dashboard',
  clientId: 'The app’s Client ID',
  clientIdPlaceholder: '32 characters',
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
  notConnected: 'No account',
  switchAccountHint: 'Spotify offers the account already signed in. Choose “Not you?” to use the other one.',
  sameAccount: 'Choose an account other than the “From” one.',
  refusedTitle: 'Account refused by Spotify',
  refusedBody: 'Add the email of this account in User Management in the Spotify Dashboard, then try again.',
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
  selectAll: 'All',
  selectNone: 'None',
  followed: 'Followed',
  nothingSelected: 'Select at least one thing to copy.',
  selectedItems: (n: number) => (n === 1 ? '1 item selected' : `${fmt(n)} items selected`),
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
  reviewLocal: (n: number) => (n === 1 ? '1 local file cannot be copied.' : `${fmt(n)} local files cannot be copied.`),
  start: 'Start transfer',
  back: 'Back',
  running: 'Transferring',
  stoppedTitle: 'Transfer paused',
  keepOpen: 'Keep this page open.',
  connectBoth: 'Connect both accounts.',
  toFollow: 'To follow',
  waitSpotify: (min: number) => `Spotify asks to wait ${fmt(min)} min before going on.`,
  pause: 'Pause',
  resume: 'Resume',
  done: 'Done',
  doneTitle: 'Transfer complete',
  statAdded: 'Added',
  statAlready: 'Already there',
  statFailed: 'Not transferred',
  notTransferred: 'Not transferred',
  refusedItem: 'Refused by Spotify',
  stepStopped: 'Spotify stopped responding',
  retryFailed: 'Retry failed items',
  newTransfer: 'New transfer',
  openSpotify: 'Open Spotify',
  interrupted: (done: number, total: number) => `A transfer stopped at ${fmt(done)} of ${fmt(total)}.`,
  discard: 'Discard',
  loading: 'Loading',
  language: 'Language',
};

type Dict = typeof en;

const fr: Dict = {
  appName: 'Spotify Migration',
  setupTitle: 'Relie ton app Spotify',
  setupApp: 'Crée une app Spotify',
  setupRedirect: 'Ajoute cette Redirect URI à l’app',
  setupUsers: 'Autorise les deux comptes',
  setupUsersDetail: 'Dans User Management, ajoute l’e-mail Spotify des deux comptes.',
  openDashboard: 'Ouvrir le Dashboard',
  clientId: 'Client ID de l’app',
  clientIdPlaceholder: '32 caractères',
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
  notConnected: 'Aucun compte',
  switchAccountHint: 'Spotify propose le compte déjà connecté. Choisis « Ce n’est pas vous ? » pour utiliser l’autre.',
  sameAccount: 'Choisis un autre compte que celui de « Depuis ».',
  refusedTitle: 'Compte refusé par Spotify',
  refusedBody: 'Ajoute l’e-mail de ce compte dans User Management du Spotify Dashboard, puis réessaie.',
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
  selectAll: 'Toutes',
  selectNone: 'Aucune',
  followed: 'Suivie',
  nothingSelected: 'Choisis au moins un élément à copier.',
  selectedItems: (n) => (n === 1 ? '1 élément sélectionné' : `${fmt(n)} éléments sélectionnés`),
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
  reviewLocal: (n) => (n === 1 ? '1 fichier local ne peut pas être copié.' : `${fmt(n)} fichiers locaux ne peuvent pas être copiés.`),
  start: 'Lancer le transfert',
  back: 'Retour',
  running: 'Transfert en cours',
  stoppedTitle: 'Transfert en pause',
  keepOpen: 'Garde cette page ouverte.',
  connectBoth: 'Connecte les deux comptes.',
  toFollow: 'À suivre',
  waitSpotify: (min) => `Spotify demande d’attendre ${fmt(min)} min avant de continuer.`,
  pause: 'Pause',
  resume: 'Reprendre',
  done: 'Terminé',
  doneTitle: 'Transfert terminé',
  statAdded: 'Ajoutés',
  statAlready: 'Déjà présents',
  statFailed: 'Non transférés',
  notTransferred: 'Non transférés',
  refusedItem: 'Refusé par Spotify',
  stepStopped: 'Spotify a cessé de répondre',
  retryFailed: 'Réessayer les échecs',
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
