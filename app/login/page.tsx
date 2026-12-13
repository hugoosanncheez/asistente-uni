import { redirect } from "next/navigation";
import { hasPassword, authDisabled } from "@/lib/auth";
import { login } from "../actions";

export const dynamic = "force-dynamic";

export default async function Login() {
  if (await authDisabled()) redirect("/");
  const first = !hasPassword();
  return (
    <div className="login">
      <h1>🎓 Asistente UNI</h1>
      <p className="muted">{first ? "Primer uso: crea una contraseña para proteger tus datos (mínimo 10 caracteres). Es solo de esta aplicación, no es la de UACloud." : "Introduce tu contraseña."}</p>
      <form action={login} className="card form">
        <input type="password" name="password" placeholder="Contraseña" required autoFocus autoComplete={first ? "new-password" : "current-password"} />
        {first && <input type="password" name="password2" placeholder="Repite la contraseña" required autoComplete="new-password" />}
        <button className="btn">{first ? "Crear y entrar" : "Entrar"}</button>
      </form>
    </div>
  );
}
