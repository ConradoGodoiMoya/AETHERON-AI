import { RoboticsShell } from "@/components/robotics/RoboticsShell";
import { OsStoreProvider } from "@/lib/store/os";

export const metadata = { title: "AETHERON ROBOTICS · Robôs e Hardware 3D" };

export default function RoboticsPage() {
  return (
    <OsStoreProvider workspace="hardware">
      <RoboticsShell />
    </OsStoreProvider>
  );
}
