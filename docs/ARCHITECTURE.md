# Architecture — Spotify Migration Tool

## Objectif et périmètre

Spotify Migration Tool est une application web Flask qui aide à copier une bibliothèque Spotify d’un compte source vers un compte destination. Le périmètre actuellement codé couvre :

- l’authentification OAuth Spotify séparée pour le compte source et le compte destination ;
- la migration des titres likés ;
- la recréation de playlists non locales sur le compte destination ;
- un retour de progression en temps réel via Server-Sent Events (SSE).

La documentation ci-dessous décrit le code présent sur la branche par défaut au moment de cette maintenance, principalement `app.py`, `spotify_transfer.py`, `templates/` et `requirements.txt`.

## Architecture globale

```mermaid
flowchart TD
    Browser[Utilisateur navigateur] --> Flask[Flask app.py]
    Flask --> Setup[Page setup / credentials Spotify]
    Flask --> SourceOAuth[OAuth source Spotipy]
    Flask --> DestOAuth[OAuth destination Spotipy]
    SourceOAuth --> SpotifyAPI[Spotify Web API]
    DestOAuth --> SpotifyAPI
    Flask --> Transfer[spotify_transfer.py]
    Transfer --> Pagination[get_all_items]
    Transfer --> Batch[batch_process]
    Transfer --> SpotifyAPI
    Flask --> CacheSource[.cache-source]
    Flask --> CacheDest[.cache-dest]
    Flask --> SSE[stream_transfer SSE]
    SSE --> Browser
```

## Briques principales

| Brique | Fichiers | Responsabilité |
| --- | --- | --- |
| Application web | `app.py` | Expose les routes Flask, gère la session, construit les managers OAuth Spotipy et sert les pages HTML. |
| Authentification source/destination | `create_auth_manager()` dans `app.py` | Crée deux flux OAuth avec scopes différents et caches séparés. |
| Moteur de transfert | `spotify_transfer.py` | Parcourt l’API Spotify paginée, batch les IDs de morceaux et applique les écritures côté destination. |
| Templates | `templates/*.html` | Interface de configuration, connexion des deux comptes et lancement de transfert. |
| État local | `.cache-source`, `.cache-dest`, session Flask | Stockage local des tokens OAuth et des identifiants client saisis pendant la session. |

## Flux clé : transfert d’une bibliothèque

```mermaid
sequenceDiagram
    participant U as Utilisateur
    participant W as Flask app.py
    participant S as Spotify source
    participant D as Spotify destination
    participant T as spotify_transfer.py

    U->>W: Saisit client_id/client_secret sur /setup
    U->>W: Connecte le compte source
    W->>S: OAuth avec scopes lecture
    S-->>W: Token source caché dans .cache-source
    U->>W: Connecte le compte destination
    W->>D: OAuth avec scopes écriture
    D-->>W: Token destination caché dans .cache-dest
    U->>W: Lance /stream_transfer
    W->>T: transfer_liked_songs + transfer_playlists
    T->>S: Lit likes/playlists avec pagination
    T->>D: Ajoute titres et crée playlists par batch
    W-->>U: Événements SSE de progression
```

## Données et persistance

Ce projet n’utilise pas de base de données. La persistance est locale et minimale :

```mermaid
erDiagram
    FLASK_SESSION {
      string client_id
      string client_secret
    }
    CACHE_SOURCE {
      string access_token
      string refresh_token
      datetime expires_at
    }
    CACHE_DEST {
      string access_token
      string refresh_token
      datetime expires_at
    }
    SPOTIFY_ACCOUNT_SOURCE ||--o{ CACHE_SOURCE : authenticates
    SPOTIFY_ACCOUNT_DEST ||--o{ CACHE_DEST : authenticates
```

- `.cache-source` et `.cache-dest` sont les caches Spotipy des tokens OAuth ; ils doivent rester locaux et ne pas être versionnés.
- `client_id` et `client_secret` sont stockés dans la session Flask pendant l’usage de l’application.
- Les playlists et titres transférés restent dans Spotify ; l’application ne conserve pas d’historique métier.

## Runtime, configuration et déploiement

- Runtime : Python + Flask + Spotipy.
- Lancement local : `python app.py`.
- Port par défaut : `5000`, ou variable `PORT` si définie.
- Variables utiles :
  - `FLASK_SECRET_KEY` pour signer les sessions Flask ;
  - identifiants Spotify saisis via l’écran `/setup`.
- Redirect URIs à déclarer côté Spotify :
  - `/callback/source` ;
  - `/callback/dest`.

## Limites connues et points ouverts

- Le `app.secret_key` possède un fallback de développement : en déploiement réel, définir impérativement `FLASK_SECRET_KEY`.
- Les tokens OAuth sont stockés dans des fichiers locaux ; prévoir une rotation/suppression si la machine est partagée.
- Les erreurs Spotipy sont renvoyées comme messages de progression mais ne sont pas centralisées dans un système de logs structuré.
- Le transfert est idempotent seulement partiellement : relancer peut recréer des playlists déjà copiées.
- Les fichiers locaux dans les playlists Spotify sont ignorés, conformément au code actuel.
