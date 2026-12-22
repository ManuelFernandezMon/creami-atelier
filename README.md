# Creami Atelier — Recetario & Chef IA para Ninja Creami Deluxe (24 oz)

Aplicación **Web + PWA instalable + APK Android (Capacitor)** diseñada específicamente para la **Ninja Creami Deluxe (vasos de 24 oz / 710 ml)**.

## Funciones principales

- **Recetario & Búsqueda**: Guarda tus recetas, filtra por los programas Deluxe (`Lite Ice Cream`, `Ice Cream`, `Gelato`, `Sorbet`, `Frozen Yogurt`, `Creamiccino`, `Slushi`, etc.), busca por ingrediente o etiqueta, marca favoritos, califica con estrellas y usa la lista interactiva mientras cocinas.
- **Chef IA gratuita (Google Gemini)**:
  1. **Crear Receta 24 oz** según tus ingredientes, antojos o metas de calorías/proteína.
  2. **Adaptar a Deluxe 24 oz** desde cualquier receta normal de helado o Ninja Creami 16 oz.
  3. **Doctor de Texturas** para diagnosticar y corregir helados polvorosos, con cristales de hielo o muy líquidos.
  4. **Calculadora de Macros** por vaso completo y por porción, con sugerencias de mejoras.
- **Sincronización en la nube gratis (Firebase)** con cuenta de Google o correo, soporte **100% offline** (LocalStorage) y exportación/importación JSON.

## Cómo ejecutar en desarrollo (Web / PWA)

```bash
npm install
npm run dev
```

## Cómo configurar Google Gemini gratis

1. Ve a [aistudio.google.com/apikey](https://aistudio.google.com/apikey) con tu cuenta de Google.
2. Haz clic en **Create API key** (plan gratuito sin tarjeta de crédito).
3. Abre la app → pestaña **Ajustes** → pega tu clave y pulsa **Probar conexión**.

## Cómo activar la sincronización en la nube (Firebase, plan Spark gratis)

La app ya trae configurado un proyecto de Firebase. Para usar uno propio:

1. Crea un proyecto en [console.firebase.google.com](https://console.firebase.google.com).
2. Activa **Authentication** (Google y correo/contraseña) y **Firestore Database**.
3. En Firestore → **Reglas**, publica las reglas que se copian desde la pestaña **Ajustes** de la app (cada usuario solo accede a sus recetas).
4. Pega tu `firebaseConfig` en **Ajustes**, o define `VITE_FIREBASE_PROJECT_ID` y `VITE_FIREBASE_API_KEY`.

## Cómo generar el APK de Android (Capacitor)

```bash
npm run build
npx cap add android   # Solo la primera vez
npx cap sync android
npx cap open android  # Abre Android Studio → Build → Build APK(s)
```
