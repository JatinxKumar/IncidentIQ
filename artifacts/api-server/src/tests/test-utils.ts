import { inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { telemetryTable, incidentsTable, reportsTable } from '@workspace/db/schema';
export const testPassword = randomUUID();
const users: string[] = [];
const repos: string[] = [];
import { db } from '@workspace/db';
import { usersTable, repositoriesTable } from '@workspace/db/schema';
import bcrypt from 'bcrypt';

// Create a test user
export async function createTestUser(email = 'test@example.com') {
    const hashedPassword = await bcrypt.hash(testPassword, 10);
    const [user] = await db.insert(usersTable).values({
        email: randomUUID() + '-' + email,
        username: email.split('@')[0],
        passwordHash: hashedPassword,
        role: 'analyst',
        isActive: true,
    }).returning();
    users.push(user.id);
    return user;
}

// Create a test repository for a user
export async function createTestRepository(userId: string) {
    const [repo] = await db.insert(repositoriesTable).values({
        userId,
        name: 'test-repo',
        url: 'https://example.org/' + randomUUID(),
        branch: 'main',
        status: 'connected',
        monitoringEnabled: true,
        language: 'typescript',
    }).returning();
    repos.push(repo.id);
    return repo;
}


export async function cleanupTestData() {
    await db.delete(reportsTable).where(inArray(reportsTable.generatedBy, users));
    await db.delete(incidentsTable).where(inArray(incidentsTable.createdBy, users));
    await db.delete(telemetryTable).where(inArray(telemetryTable.repositoryId, repos));
    await db.delete(repositoriesTable).where(inArray(repositoriesTable.id, repos));
    await db.delete(usersTable).where(inArray(usersTable.id, users));
}
