import { resetFixtures } from "./db";

export default async function globalSetup() {
  await resetFixtures();
}
