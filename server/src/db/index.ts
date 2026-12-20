import { UsersRepository } from './users';
import { FriendsRepository } from './friends';
import { AuthRepository } from './auth';
import { RoomsRepository } from './rooms';
import { NotificationsRepository } from './notifications';
import { MessagesRepository } from './messages';
import path from 'node:path';
import fs from 'node:fs';
import { dataRoot } from '../paths';

import { DatabaseSync } from 'node:sqlite';

import { initializeDatabaseSchema } from './schema';

export class ChatDatabase {
  readonly users: UsersRepository;
  readonly friends: FriendsRepository;
  readonly auth: AuthRepository;
  readonly rooms: RoomsRepository;
  readonly notifications: NotificationsRepository;
  readonly messages: MessagesRepository;
  private readonly db: DatabaseSync;

  constructor(dbPath?: string) {
    const resolvedPath = dbPath || path.join(dataRoot, 'data/calconne.db');
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    this.db = new DatabaseSync(resolvedPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.users = new UsersRepository(this.db);
    this.friends = new FriendsRepository(this.db, this.users);
    this.auth = new AuthRepository(this.db, this.users, this.friends);
    this.rooms = new RoomsRepository(this.db, this.users, this.friends);
    this.notifications = new NotificationsRepository(this.db);
    this.messages = new MessagesRepository(this.db, this.rooms);
    initializeDatabaseSchema(this.db, () => this.users.generateUniqueFriendCode());
    this.db
      .prepare("DELETE FROM sessions WHERE token NOT LIKE 'v1:%' OR expires_at <= ?")
      .run(new Date().toISOString());
  }

  close(): void {
    this.db.close();
  }

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
}
