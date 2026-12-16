package com.creamiatelier.deluxe;

import android.app.Activity;
import android.os.CancellationSignal;
import androidx.annotation.NonNull;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    @PluginMethod
    public void signIn(PluginCall call) {
        String clientId = call.getString("clientId");
        if (clientId == null || clientId.trim().isEmpty()) {
            call.reject("Falta el Web Client ID de Google.");
            return;
        }

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("No se pudo acceder a la actividad de Android.");
            return;
        }

        // Credential Manager UI MUST be launched on the main Android UI thread
        activity.runOnUiThread(() -> launchCredentialPicker(activity, clientId.trim(), call, true));
    }

    private void launchCredentialPicker(
        Activity activity,
        String clientId,
        PluginCall call,
        boolean useSignInButtonOption
    ) {
        try {
            GetCredentialRequest.Builder reqBuilder = new GetCredentialRequest.Builder();
            if (useSignInButtonOption) {
                GetSignInWithGoogleOption googleOption = new GetSignInWithGoogleOption.Builder(clientId)
                    .build();
                reqBuilder.addCredentialOption(googleOption);
            } else {
                GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(clientId)
                    .build();
                reqBuilder.addCredentialOption(googleIdOption);
            }

            CredentialManager credentialManager = CredentialManager.create(activity);
            credentialManager.getCredentialAsync(
                activity,
                reqBuilder.build(),
                new CancellationSignal(),
                Executors.newSingleThreadExecutor(),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse result) {
                        Credential credential = result.getCredential();
                        if (
                            credential instanceof CustomCredential &&
                            GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())
                        ) {
                            try {
                                GoogleIdTokenCredential googleCred =
                                    GoogleIdTokenCredential.createFrom(credential.getData());
                                JSObject ret = new JSObject();
                                ret.put("idToken", googleCred.getIdToken());
                                ret.put("email", googleCred.getId());
                                ret.put("displayName", googleCred.getDisplayName());
                                call.resolve(ret);
                            } catch (Exception e) {
                                call.reject("Error al leer el token de Google: " + e.getMessage());
                            }
                        } else {
                            call.reject("Tipo de credencial de Google inesperado.");
                        }
                    }

                    @Override
                    public void onError(@NonNull GetCredentialException e) {
                        String detail = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                        // If SignInWithGoogleOption fails on this device, retry once with GetGoogleIdOption
                        if (useSignInButtonOption && !(e instanceof GetCredentialCancellationException)) {
                            activity.runOnUiThread(() ->
                                launchCredentialPicker(activity, clientId, call, false)
                            );
                            return;
                        }
                        if (e instanceof GetCredentialCancellationException) {
                            call.reject("Inicio de sesión cancelado (" + detail + ")");
                        } else if (e instanceof NoCredentialException) {
                            call.reject("No se encontraron cuentas de Google disponibles (" + detail + ")");
                        } else {
                            call.reject("Error de Google Sign-In: " + detail);
                        }
                    }
                }
            );
        } catch (Exception e) {
            call.reject("No se pudo abrir el selector de Google: " + e.getMessage());
        }
    }
}
