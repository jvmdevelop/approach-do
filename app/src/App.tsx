import { useSession } from "./entities/session/model/session";
import { HomePage } from "./pages/home/ui/HomePage";
import { PatientApp } from "./pages/patient/ui/PatientApp";
import { DoctorApp } from "./pages/doctor/ui/DoctorApp";

export default function App() {
  const { session } = useSession();
  if (!session) return <HomePage />;
  return session.role === "patient" ? <PatientApp key={session.clinic.id} /> : <DoctorApp key={session.clinic.id} />;
}
