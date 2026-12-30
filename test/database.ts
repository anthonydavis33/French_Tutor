import { openDatabase } from "../desktop/database";

/** Real SQLite in memory. */
export const testDatabase = () => openDatabase(":memory:");
