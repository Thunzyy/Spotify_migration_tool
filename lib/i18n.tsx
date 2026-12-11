import { loadJSON, saveJSON } from '@/lib/storage';
import { getLocales } from 'expo-localization';
import * as React from 'react';

export type Lang = 'en' | 'fr';

const en = {
  appName: 'Spotify Migration',
  setupTitle: 'Connect your Spotify app',
  setupStep1: 'Create an app in the Spotify Developer Dashboard.',
  setupStep2: 'In its settings, add this Redirect URI:',
  setupStep3: 'In User Management, add both accounts with their name and email.',
  setupStep4: 'Paste the app’s Client ID.',
  openDashboard: 'Open the Dashboard',
  clientId: 'Client ID',
  clientIdInvalid: 'A Client ID has 32 letters and digits.',
  copy: 'Copy',
  copied: 'Copied',
  continue: 'Continue',
  changeClientId: 'Change Client ID',
  from: 'From',
  to: 'To',
  connect: 'Connect',
  disconnect: 'Disconnect',
  notConnected: 'No account',
  switchAccountHint: 'Spotify offers the account already signed in. Choose “Not you?” to use the other one.',
  sameAccount: 'Both sides use the same account. Disconnect “To” and connect the other account.',
  refused: 'Spotify refused this account. Add it in User Management in the Spotify Dashboard, then connect again.',
  sessionExpired: 'The session expired. Connect again.',
  loginFailed: 'Spotify login failed. Try again.',
  networkError: 'Spotify did not respond. Check your connection and try again.',
  whatToCopy: 'What to copy',
  liked: 'Liked songs',
  playlists: 'Playlists',
  albums: 'Albums',
  shows: 'Podcasts',
  episodes: 'Saved episodes',
  artists: 'Followed artists',
  selectAll: 'All',
  selectNone: 'None',
  followed: 'Followed',
  tracks: (n: number) => `${fmt(n)} ${n === 1 ? 'track' : 'tracks'}`,
  playlistsSelected: (n: number, total: number) => `${fmt(n)} of ${fmt(total)}`,
  review: 'Review',
  reviewTitle: 'Review',
  reviewLiked: (n: number) => `${fmt(n)} liked ${n === 1 ? 'song' : 'songs'}`,
  reviewCopied: (n: number) => `${fmt(n)} ${n === 1 ? 'playlist' : 'playlists'} copied`,
  reviewFollowed: (n: number) => `${fmt(n)} ${n === 1 ? 'playlist' : 'playlists'} followed`,
  reviewAlbums: (n: number) => `${fmt(n)} ${n === 1 ? 'album' : 'albums'}`,
  reviewShows: (n: number) => `${fmt(n)} ${n === 1 ? 'podcast' : 'podcasts'}`,
  reviewEpisodes: (n: number) => `${fmt(n)} saved ${n === 1 ? 'episode' : 'episodes'}`,
  reviewArtists: (n: number) => `${fmt(n)} followed ${n === 1 ? 'artist' : 'artists'}`,
  reviewLocal: (n: number) => `${fmt(n)} local ${n === 1 ? 'file' : 'files'} cannot be copied`,
  reviewFollowedWhy: 'Playlists made by other people are followed: Spotify does not share their tracks with apps.',
  nothingSelected: 'Select at least one thing to copy.',
  start: 'Start transfer',
  back: 'Back',
  running: 'Transferring',
  paused: 'Paused',
  keepOpen: 'Keep this page open until the end.',
  pause: 'Pause',
  resume: 'Resume',
  waiting: 'Waiting',
  done: 'Done',
  doneTitle: 'Transfer complete',
  stoppedTitle: 'Transfer paused',
  added: (n: number) => `${fmt(n)} added`,
  alreadyThere: (n: number) => `${fmt(n)} already there`,
  failed: (n: number) => `${fmt(n)} failed`,
  notTransferred: 'Not transferred',
  finish: 'Back to start',
  interrupted: (done: number, total: number) => `A transfer stopped at ${fmt(done)} of ${fmt(total)}.`,
  discard: 'Discard',
  loading: 'Loading',
  language: 'Language',
};

type Dict = typeof en;

const fr: Dict = {
  appName: 'Spotify Migration',
  setupTitle: 'Relie ton app Spotify',
  setupStep1: 'Crée une app dans le Spotify Developer Dashboard.',
  setupStep2: 'Dans ses réglages, ajoute cette Redirect URI :',
  setupStep3: 'Dans User Management, ajoute les deux comptes avec leur nom et leur e-mail.',
  setupStep4: 'Colle le Client ID de l’app.',
  openDashboard: 'Ouvrir le Dashboard',
  clientId: 'Client ID',
  clientIdInvalid: 'Un Client ID compte 32 lettres et chiffres.',
  copy: 'Copier',
  copied: 'Copié',
  continue: 'Continuer',
  changeClientId: 'Changer de Client ID',
  from: 'Depuis',
  to: 'Vers',
  connect: 'Connecter',
  disconnect: 'Déconnecter',
  notConnected: 'Aucun compte',
  switchAccountHint: 'Spotify propose le compte déjà connecté. Choisis « Ce n’est pas vous ? » pour utiliser l’autre.',
  sameAccount: 'Les deux côtés utilisent le même compte. Déconnecte « Vers » et connecte l’autre compte.',
  refused: 'Spotify a refusé ce compte. Ajoute-le dans User Management du Spotify Dashboard, puis reconnecte-le.',
  sessionExpired: 'La session a expiré. Reconnecte le compte.',
  loginFailed: 'La connexion à Spotify a échoué. Réessaie.',
  networkError: 'Spotify ne répond pas. Vérifie ta connexion et réessaie.',
  whatToCopy: 'À copier',
  liked: 'Titres likés',
  playlists: 'Playlists',
  albums: 'Albums',
  shows: 'Podcasts',
  episodes: 'Épisodes enregistrés',
  artists: 'Artistes suivis',
  selectAll: 'Toutes',
  selectNone: 'Aucune',
  followed: 'Suivie',
  tracks: (n) => `${fmt(n)} ${n === 1 ? 'titre' : 'titres'}`,
  playlistsSelected: (n, total) => `${fmt(n)} sur ${fmt(total)}`,
  review: 'Vérifier',
  reviewTitle: 'Récapitulatif',
  reviewLiked: (n) => `${fmt(n)} ${n === 1 ? 'titre liké' : 'titres likés'}`,
  reviewCopied: (n) => `${fmt(n)} ${n === 1 ? 'playlist copiée' : 'playlists copiées'}`,
  reviewFollowed: (n) => `${fmt(n)} ${n === 1 ? 'playlist suivie' : 'playlists suivies'}`,
  reviewAlbums: (n) => `${fmt(n)} ${n === 1 ? 'album' : 'albums'}`,
  reviewShows: (n) => `${fmt(n)} ${n === 1 ? 'podcast' : 'podcasts'}`,
  reviewEpisodes: (n) => `${fmt(n)} ${n === 1 ? 'épisode enregistré' : 'épisodes enregistrés'}`,
  reviewArtists: (n) => `${fmt(n)} ${n === 1 ? 'artiste suivi' : 'artistes suivis'}`,
  reviewLocal: (n) => `${fmt(n)} ${n === 1 ? 'fichier local ne peut' : 'fichiers locaux ne peuvent'} pas être copiés`,
  reviewFollowedWhy: 'Les playlists créées par d’autres sont suivies : Spotify ne donne pas leurs titres aux apps.',
  nothingSelected: 'Choisis au moins un élément à copier.',
  start: 'Lancer le transfert',
  back: 'Retour',
  running: 'Transfert en cours',
  paused: 'En pause',
  keepOpen: 'Garde cette page ouverte jusqu’à la fin.',
  pause: 'Pause',
  resume: 'Reprendre',
  waiting: 'En attente',
  done: 'Terminé',
  doneTitle: 'Transfert terminé',
  stoppedTitle: 'Transfert en pause',
  added: (n) => `${fmt(n)} ${n === 1 ? 'ajouté' : 'ajoutés'}`,
  alreadyThere: (n) => `${fmt(n)} déjà ${n === 1 ? 'présent' : 'présents'}`,
  failed: (n) => `${fmt(n)} en échec`,
  notTransferred: 'Non transférés',
  finish: 'Retour au début',
  interrupted: (done, total) => `Un transfert s’est arrêté à ${fmt(done)} sur ${fmt(total)}.`,
  discard: 'Abandonner',
  loading: 'Chargement',
  language: 'Langue',
};

const DICTS: Record<Lang, Dict> = { en, fr };

let currentLang: Lang = 'en';

function fmt(n: number): string {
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
