# Bulles – conversation sous-titrée pour iPhone

Web app (PWA) pour personne malentendante :
- transcrit en direct ce que disent les gens autour, **une couleur par personne** ;
- toucher une bulle pour corriger qui a parlé (option « aussi pour la suite ») ;
- en option (désactivée par défaut, dans ⚙️) : écrire un texte → le téléphone le lit à voix haute ;
- grand texte réglable, écran maintenu allumé, historique des conversations ;
- pause automatique après un silence pour économiser le crédit.

Aucun serveur : tout est statique, la clé Deepgram reste dans le téléphone (localStorage).

## Coût

Pas d'abonnement. Deepgram offre 200 $ de crédit à l'inscription, soit plusieurs
centaines d'heures de conversation. Ensuite ~0,45 $/heure d'écoute, payé à l'usage.
Consommation de données : ~115 Mo par heure d'écoute (préférer le Wi-Fi).

## Mise en place (une seule fois)

1. **Clé Deepgram** : créer un compte sur https://console.deepgram.com → *API Keys* → *Create a New API Key* (rôle *Member*). Copier la clé.
2. **Mettre en ligne** (HTTPS obligatoire pour le micro) : par exemple glisser ce dossier sur https://app.netlify.com/drop, ou GitHub Pages / Cloudflare Pages.
3. Sur l'iPhone, ouvrir l'adresse dans **Safari** → bouton Partager → **Sur l'écran d'accueil**.
4. Ouvrir l'app, coller la clé dans les réglages ⚙️, renommer les personnes, autoriser le micro.

### Configuration par lien

Plus simple : envoyer directement le lien avec la clé, par exemple
`https://mrdeymo.github.io/speechtotext-app/?key=CLE_DEEPGRAM`
(le bouton « Copier le lien de configuration » dans ⚙️ le génère).
Ouvrir ce lien dans Safari, puis « Sur l'écran d'accueil » : l'app installée garde la clé.

⚠️ Toute personne qui a ce lien peut consommer le crédit Deepgram. En cas de fuite,
supprimer la clé dans la console Deepgram et en créer une nouvelle.

## Conseils d'usage

- Poser le téléphone au milieu de la table, entre les personnes.
- La séparation des voix marche bien à 2-3 personnes qui ne se coupent pas trop ; quand elle se trompe, toucher la bulle.
- Le micro est coupé automatiquement pendant que le téléphone lit un message.
