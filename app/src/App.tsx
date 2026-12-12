import { useSession } from "./entities/session/model/session";
import { HomePage } from "./pages/home/ui/HomePage";
import { PatientApp } from "./pages/patient/ui/PatientApp";
import { DoctorApp } from "./pages/doctor/ui/DoctorApp";
import { ManagerApp } from "./pages/manager/ui/ManagerApp";
import { AppLock } from "./features/app-lock/ui/AppLock";

export default function App() {
  const { session } = useSession();
  if (!session) return <HomePage />;
  return (
    <AppLock>
      {session.role === "patient" ? (
        <PatientApp key={session.clinic.id} />
      ) : session.role === "manager" ? (
        <ManagerApp key={session.clinic.id} />
      ) : (
        <DoctorApp key={session.clinic.id} />
      )}
    </AppLock>
  );
}
