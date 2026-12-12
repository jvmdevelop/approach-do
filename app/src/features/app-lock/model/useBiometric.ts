import { useEffect, useState } from "react";
import { biometricKind, isIos, type BiometricKind } from "../../../shared/lib/vault";

export function useBiometric() {
  const [kind, setKind] = useState<BiometricKind | null>(null);
  useEffect(() => {
    let alive = true;
    void biometricKind().then((value) => alive && setKind(value));
    return () => {
      alive = false;
    };
  }, []);
  return kind;
}

export function biometricLabelKey(kind: BiometricKind) {
  if (kind === "face") return "lock.bioFace";
  if (kind === "fingerprint") return isIos ? "lock.bioTouch" : "lock.bioFinger";
  return "lock.bioAny";
}
