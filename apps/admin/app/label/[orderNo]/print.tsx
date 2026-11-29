"use client";

import { Button } from "@frosmart/ui";

export function PrintButton() {
  return <Button onClick={() => window.print()}>Cetak label</Button>;
}
