import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { GET as getForms, POST as createForm } from "../src/app/api/v1/tenant/forms/route";
import { GET as getForm, PUT as updateForm } from "../src/app/api/v1/tenant/forms/[formId]/route";
import { POST as publishForm } from "../src/app/api/v1/tenant/forms/[formId]/publish/route";
import { POST as activateForm } from "../src/app/api/v1/tenant/forms/[formId]/activate/route";
import { GET as getTags, POST as createTag } from "../src/app/api/v1/tenant/nfc-tags/route";
import { PATCH as updateTag } from "../src/app/api/v1/tenant/nfc-tags/[tagId]/route";
import { GET as getPublicSurvey } from "../src/app/api/v1/public/tags/[token]/route";
import { POST as createPublicResponse } from "../src/app/api/v1/public/tags/[token]/responses/route";
import { createSessionMaterial, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { getPrismaClient } from "../src/lib/prisma";
import { createSurveySnapshotToken } from "../src/lib/survey-snapshot";
import {
  createSurveyToken,
  MAX_PUBLIC_RESPONSES_PER_WINDOW,
  PUBLIC_RESPONSE_WINDOW_MS,
} from "../src/lib/survey-server";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl || process.env.DATABASE_URL !== testDatabaseUrl) {
  throw new Error("Run database integration tests through `pnpm db:test`.");
}

const prisma = getPrismaClient();
const applicationOrigin = "http://localhost:3000";
const canonicalOrigin = "https://surveys.example.test";

test("survey authoring, publication and NFC responses preserve tenant and version boundaries", async (t) => {
  const suffix = randomUUID();
  const tenantA = await prisma.tenant.create({
    data: { name: `Negocio A ${suffix}`, slug: `survey-a-${suffix}` },
  });
  const tenantB = await prisma.tenant.create({
    data: { name: `Negocio B ${suffix}`, slug: `survey-b-${suffix}` },
  });
  const ownerA = await createUser(`survey-owner-a-${suffix}@example.test`);
  const adminA = await createUser(`survey-admin-a-${suffix}@example.test`);
  const viewerA = await createUser(`survey-viewer-a-${suffix}@example.test`);
  const ownerB = await createUser(`survey-owner-b-${suffix}@example.test`);
  const withoutSelection = await createUser(`survey-no-selection-${suffix}@example.test`);

  await prisma.membership.createMany({
    data: [
      { userId: ownerA.id, tenantId: tenantA.id, role: "OWNER" },
      { userId: adminA.id, tenantId: tenantA.id, role: "ADMIN" },
      { userId: viewerA.id, tenantId: tenantA.id, role: "VIEWER" },
      { userId: ownerB.id, tenantId: tenantB.id, role: "OWNER" },
      { userId: withoutSelection.id, tenantId: tenantA.id, role: "OWNER" },
    ],
  });

  const ownerASession = await createSession(ownerA.id, tenantA.id);
  const adminASession = await createSession(adminA.id, tenantA.id);
  const viewerASession = await createSession(viewerA.id, tenantA.id);
  const ownerBSession = await createSession(ownerB.id, tenantB.id);
  const noSelectionSession = await createSession(withoutSelection.id, null);
  const originalAppOrigin = process.env.APP_ORIGIN;
  const originalSnapshotSecret = process.env.SURVEY_SNAPSHOT_SECRET;
  process.env.APP_ORIGIN = canonicalOrigin;
  process.env.SURVEY_SNAPSHOT_SECRET = "survey-integration-snapshot-secret-32-bytes-minimum";

  const tenantAFormIds: string[] = [];
  const tenantBFormIds: string[] = [];
  const tagIds: string[] = [];
  let tenantAFormId: string | null = null;
  let tenantBFormId: string | null = null;
  let legacyTag: { id: string; token: string; url: string } | null = null;
  t.after(async () => {
    try {
      await prisma.response.deleteMany({ where: { formId: { in: [...tenantAFormIds, ...tenantBFormIds] } } });
      await prisma.nfcTag.deleteMany({ where: { id: { in: tagIds } } });
      await prisma.tenant.updateMany({
        where: { id: { in: [tenantA.id, tenantB.id] } },
        data: { activeFormId: null },
      });
      await prisma.formVersion.deleteMany({ where: { formId: { in: [...tenantAFormIds, ...tenantBFormIds] } } });
      await prisma.form.deleteMany({ where: { id: { in: [...tenantAFormIds, ...tenantBFormIds] } } });
      const responseLimitKeys = tagIds.map((id) =>
        createHash("sha256").update(`survey-response\0${id}`).digest("hex"),
      );
      await prisma.authAttemptLimit.deleteMany({ where: { key: { in: responseLimitKeys } } });
      const userIds = [ownerA.id, adminA.id, viewerA.id, ownerB.id, withoutSelection.id];
      await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.membership.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.tenant.deleteMany({ where: { id: { in: [tenantA.id, tenantB.id] } } });
    } finally {
      if (originalAppOrigin === undefined) delete process.env.APP_ORIGIN;
      else process.env.APP_ORIGIN = originalAppOrigin;
      if (originalSnapshotSecret === undefined) delete process.env.SURVEY_SNAPSHOT_SECRET;
      else process.env.SURVEY_SNAPSHOT_SECRET = originalSnapshotSecret;
      await prisma.$disconnect();
    }
  });

  await t.test("requires an active session and tenant, and scopes collections by tenant", async () => {
    assert.equal((await getForms(request("/api/v1/tenant/forms"))).status, 401);
    assert.equal((await getForms(request("/api/v1/tenant/forms", noSelectionSession.token))).status, 409);

    const formBResponse = await createForm(request("/api/v1/tenant/forms", ownerBSession.token, {
      method: "POST",
      body: {},
    }));
    assert.equal(formBResponse.status, 201);
    const formB = (await formBResponse.json() as { form: { id: string } }).form;
    tenantBFormIds.push(formB.id);
    tenantBFormId = formB.id;
    const formBEdit = await updateForm(request(`/api/v1/tenant/forms/${formB.id}`, ownerBSession.token, {
      method: "PUT",
      body: { definition: publishableDefinition("Comentario de B") },
    }), formContext(formB.id));
    assert.equal(formBEdit.status, 200);
    const formBPublish = await publishForm(request(`/api/v1/tenant/forms/${formB.id}/publish`, ownerBSession.token, {
      method: "POST",
      body: {},
    }), formContext(formB.id));
    assert.equal(formBPublish.status, 200);
    const formBTag = await createTag(request("/api/v1/tenant/nfc-tags", ownerBSession.token, {
      method: "POST",
      body: { formId: formB.id },
    }));
    assert.equal(formBTag.status, 201);
    const tagB = (await formBTag.json() as { tag: { id: string } }).tag;
    tagIds.push(tagB.id);

    delete process.env.APP_ORIGIN;
    const originFallback = await createTag(request("/api/v1/tenant/nfc-tags", ownerBSession.token, {
      method: "POST",
      body: { formId: formB.id },
      origin: "https://request-origin.example",
      url: "https://request-origin.example/api/v1/tenant/nfc-tags",
    }));
    assert.equal(originFallback.status, 201);
    const fallbackTag = (await originFallback.json() as { tag: { id: string; token: string; url: string } }).tag;
    tagIds.push(fallbackTag.id);
    assert.equal(fallbackTag.url, `https://request-origin.example/s/t/${fallbackTag.token}`);
    process.env.APP_ORIGIN = canonicalOrigin;

    const tagsBeforeInvalidOrigin = await prisma.nfcTag.count({ where: { tenantId: tenantB.id } });
    process.env.APP_ORIGIN = "https://misconfigured.example/path";
    const invalidOrigin = await createTag(request("/api/v1/tenant/nfc-tags", ownerBSession.token, {
      method: "POST",
      body: { formId: formB.id },
      origin: "https://misconfigured.example",
      url: "https://misconfigured.example/api/v1/tenant/nfc-tags",
    }));
    assert.equal(invalidOrigin.status, 503);
    assert.equal(await prisma.nfcTag.count({ where: { tenantId: tenantB.id } }), tagsBeforeInvalidOrigin);
    process.env.APP_ORIGIN = canonicalOrigin;

    const formAResponse = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
      method: "POST",
      body: {},
    }));
    assert.equal(formAResponse.status, 201);
    const formA = (await formAResponse.json() as { form: { id: string; status: string; latestVersion: unknown } }).form;
    tenantAFormIds.push(formA.id);
    tenantAFormId = formA.id;
    assert.equal(formA.status, "DRAFT");
    assert.equal(formA.latestVersion, null);

    const ownerAList = await getForms(request("/api/v1/tenant/forms", ownerASession.token));
    const ownerAForms = (await ownerAList.json() as { forms: Array<{ id: string }> }).forms;
    assert.deepEqual(ownerAForms.map(({ id }) => id), [formA.id]);
    assert.deepEqual((await (await getTags(request("/api/v1/tenant/nfc-tags", ownerASession.token))).json() as {
      tags: unknown[];
    }).tags, []);
    const inaccessibleTag = await updateTag(request(`/api/v1/tenant/nfc-tags/${tagB.id}`, ownerASession.token, {
      method: "PATCH",
      body: { active: false },
    }), tagContext(tagB.id));
    assert.equal(inaccessibleTag.status, 404);
    assert.equal((await getForm(request(`/api/v1/tenant/forms/${formB.id}`, ownerASession.token), formContext(formB.id))).status, 404);
    assert.equal((await updateForm(request(`/api/v1/tenant/forms/${formB.id}`, ownerASession.token, {
      method: "PUT",
      body: { definition: publishableDefinition() },
    }), formContext(formB.id))).status, 404);
    assert.equal((await publishForm(request(`/api/v1/tenant/forms/${formB.id}/publish`, ownerASession.token, {
      method: "POST",
      body: {},
    }), formContext(formB.id))).status, 404);

    const selectedRead = await getForms(request("/api/v1/tenant/forms", viewerASession.token));
    assert.equal(selectedRead.status, 200);
  });

  await t.test("OWNER and ADMIN can edit and publish; VIEWER and cross-origin writes are rejected", async () => {
    const forms = (await (await getForms(request("/api/v1/tenant/forms", ownerASession.token))).json() as {
      forms: Array<{ id: string }>;
    }).forms;
    const formId = forms[0]?.id;
    assert.ok(formId);

    const viewerEdit = await updateForm(request(`/api/v1/tenant/forms/${formId}`, viewerASession.token, {
      method: "PUT",
      body: { definition: publishableDefinition() },
    }), formContext(formId));
    assert.equal(viewerEdit.status, 403);

    const noCsrf = await createForm(request("/api/v1/tenant/forms", adminASession.token, {
      method: "POST",
      body: {},
      origin: "https://attacker.example",
    }));
    assert.equal(noCsrf.status, 403);

    const invalidExtraField = await createForm(request("/api/v1/tenant/forms", adminASession.token, {
      method: "POST",
      body: { tenantId: tenantB.id },
    }));
    assert.equal(invalidExtraField.status, 400);

    const editedByAdmin = await updateForm(request(`/api/v1/tenant/forms/${formId}`, adminASession.token, {
      method: "PUT",
      body: { definition: publishableDefinition() },
    }), formContext(formId));
    assert.equal(editedByAdmin.status, 200);
    const editedForm = (await editedByAdmin.json() as { form: { draftDefinition: { title: string }; latestVersion: unknown } }).form;
    assert.equal(editedForm.draftDefinition.title, "¿Cómo fue tu visita?");
    assert.equal(editedForm.latestVersion, null);

    const viewerPublish = await publishForm(request(`/api/v1/tenant/forms/${formId}/publish`, viewerASession.token, {
      method: "POST",
      body: {},
    }), formContext(formId));
    assert.equal(viewerPublish.status, 403);

    const firstPublish = await publishForm(request(`/api/v1/tenant/forms/${formId}/publish`, ownerASession.token, {
      method: "POST",
      body: {},
    }), formContext(formId));
    assert.equal(firstPublish.status, 200);
    const version1 = (await firstPublish.json() as { form: { latestVersion: { id: string; versionNumber: number } } }).form.latestVersion;
    assert.equal(version1.versionNumber, 1);

    const repeatedPublish = await publishForm(request(`/api/v1/tenant/forms/${formId}/publish`, ownerASession.token, {
      method: "POST",
      body: {},
    }), formContext(formId));
    assert.equal(repeatedPublish.status, 200);
    assert.equal((await repeatedPublish.json() as { form: { latestVersion: { id: string; versionNumber: number } } }).form.latestVersion.id, version1.id);
    assert.equal(await prisma.formVersion.count({ where: { formId } }), 1);
  });

  await t.test("issues canonical NFC URLs and local SVG QR payloads; public responses remain on immutable versions", async () => {
    const forms = (await (await getForms(request("/api/v1/tenant/forms", ownerASession.token))).json() as {
      forms: Array<{ id: string }>;
    }).forms;
    const formId = forms[0]?.id;
    assert.ok(formId);
    const beforeTag = await getForm(request(`/api/v1/tenant/forms/${formId}`, ownerASession.token), formContext(formId));
    assert.equal(beforeTag.status, 200);
    const form = (await beforeTag.json() as { form: { latestVersion: { id: string; versionNumber: number } } }).form;
    const version1 = form.latestVersion;

    const createdTagResponse = await createTag(request("/api/v1/tenant/nfc-tags", ownerASession.token, {
      method: "POST",
      body: { formId },
      url: `${applicationOrigin}/api/v1/tenant/nfc-tags`,
    }));
    assert.equal(createdTagResponse.status, 201);
    const tag = (await createdTagResponse.json() as {
      tag: { id: string; token: string; active: boolean; url: string; qrDataUrl: string };
    }).tag;
    tagIds.push(tag.id);
    legacyTag = { id: tag.id, token: tag.token, url: tag.url };
    assert.match(tag.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(tag.url, `${canonicalOrigin}/s/t/${tag.token}`);
    assert.match(tag.qrDataUrl, /^data:image\/svg\+xml;base64,/);
    const qrSvg = Buffer.from(tag.qrDataUrl.split(",")[1] ?? "", "base64").toString("utf8");
    assert.match(qrSvg, /<svg[\s>]/);

    const tags = await getTags(request("/api/v1/tenant/nfc-tags", ownerASession.token));
    assert.equal(tags.status, 200);
    assert.deepEqual((await tags.json() as { tags: Array<{ id: string }> }).tags.map(({ id }) => id), [tag.id]);
    const viewerTagCreate = await createTag(request("/api/v1/tenant/nfc-tags", viewerASession.token, {
      method: "POST",
      body: { formId },
    }));
    assert.equal(viewerTagCreate.status, 403);

    const publicResponse = await getPublicSurvey(request(`/api/v1/public/tags/${tag.token}`), tokenContext(tag.token));
    assert.equal(publicResponse.status, 200);
    const publicSurvey = (await publicResponse.json() as {
      survey: { tenantName: string; versionId: string; snapshotToken: string; definition: { title: string } };
    }).survey;
    assert.equal(publicSurvey.tenantName, tenantA.name);
    assert.equal(publicSurvey.versionId, version1.id);
    assert.ok(publicSurvey.snapshotToken.length > 0);
    assert.equal((await getPublicSurvey(request("/api/v1/public/tags/unknown-token"), tokenContext("unknown-token"))).status, 404);

    const submitted = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: version1.id, snapshotToken: publicSurvey.snapshotToken, answers: { rating: 4, comment: "Muy bien" } },
    }), tokenContext(tag.token));
    assert.equal(submitted.status, 201);
    const storedResponse = await prisma.response.findFirstOrThrow({
      where: { tagId: tag.id },
      include: { form: true, version: true, tag: true },
    });
    assert.equal(storedResponse.tenantId, tenantA.id);
    assert.equal(storedResponse.formId, formId);
    assert.equal(storedResponse.versionId, version1.id);
    assert.equal(storedResponse.tagId, tag.id);
    assert.deepEqual(storedResponse.answers, { rating: 4, comment: "Muy bien" });

    const injectedTenant = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { tenantId: tenantB.id, versionId: version1.id, snapshotToken: publicSurvey.snapshotToken, answers: { rating: 5 } },
    }), tokenContext(tag.token));
    assert.equal(injectedTenant.status, 400);
    const injectedAnswerId = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: version1.id, snapshotToken: publicSurvey.snapshotToken, answers: { rating: 3, unexpected: "respuesta ajena" } },
    }), tokenContext(tag.token));
    assert.equal(injectedAnswerId.status, 400);
    const oversizedBody = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: version1.id, snapshotToken: publicSurvey.snapshotToken, answers: { rating: 5, comment: "x".repeat(70_000) } },
    }), tokenContext(tag.token));
    assert.ok(oversizedBody.status >= 400);

    const changedDefinition = publishableDefinition("¿Qué mejorarías?");
    const editAfterPublish = await updateForm(request(`/api/v1/tenant/forms/${formId}`, adminASession.token, {
      method: "PUT",
      body: { definition: changedDefinition },
    }), formContext(formId));
    assert.equal(editAfterPublish.status, 200);
    const secondPublish = await publishForm(request(`/api/v1/tenant/forms/${formId}/publish`, adminASession.token, {
      method: "POST",
      body: {},
    }), formContext(formId));
    assert.equal(secondPublish.status, 200);
    const version2 = (await secondPublish.json() as { form: { latestVersion: { id: string; versionNumber: number } } }).form.latestVersion;
    assert.equal(version2.versionNumber, 2);
    const version1Snapshot = (await prisma.formVersion.findUniqueOrThrow({ where: { id: version1.id } })).definition;

    const oldVersionSubmission = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: version1.id, snapshotToken: publicSurvey.snapshotToken, answers: { rating: 3, comment: "Versión antigua" } },
    }), tokenContext(tag.token));
    assert.equal(oldVersionSubmission.status, 409);
    assert.equal((await oldVersionSubmission.json() as { code: string }).code, "VERSION_CHANGED");

    const newPublicSurvey = await getPublicSurvey(request(`/api/v1/public/tags/${tag.token}`), tokenContext(tag.token));
    const currentSurvey = (await newPublicSurvey.json() as {
      survey: { versionId: string; snapshotToken: string };
    }).survey;
    assert.equal(currentSurvey.versionId, version2.id);
    assert.deepEqual((await prisma.formVersion.findUniqueOrThrow({ where: { id: version1.id } })).definition, version1Snapshot);
    assert.equal((await prisma.response.findUniqueOrThrow({ where: { id: storedResponse.id } })).versionId, version1.id);
    assert.equal(await prisma.response.count({ where: { tagId: tag.id } }), 1);

    const acceptedNewVersion = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: version2.id, snapshotToken: currentSurvey.snapshotToken, answers: { rating: 5, comment: "Listo" } },
    }), tokenContext(tag.token));
    assert.equal(acceptedNewVersion.status, 201);
  });

  await t.test("enforces per-tag rate limits, hides paused tags and resolves legacy tag URLs through the active form", async () => {
    const forms = (await (await getForms(request("/api/v1/tenant/forms", ownerASession.token))).json() as {
      forms: Array<{ id: string }>;
    }).forms;
    const formId = forms[0]?.id;
    assert.ok(formId);
    const tags = (await (await getTags(request("/api/v1/tenant/nfc-tags", ownerASession.token))).json() as {
      tags: Array<{ id: string; token: string }>;
    }).tags;
    const tag = tags[0];
    assert.ok(tag);
    const publicSurveyResponse = await getPublicSurvey(request(`/api/v1/public/tags/${tag.token}`), tokenContext(tag.token));
    assert.equal(publicSurveyResponse.status, 200);
    const publicSurvey = (await publicSurveyResponse.json() as {
      survey: { snapshotToken: string; versionId: string };
    }).survey;

    const rateLimitKey = createHash("sha256").update(`survey-response\0${tag.id}`).digest("hex");
    const limit = {
      windowStartedAt: new Date(Date.now() - Math.floor(PUBLIC_RESPONSE_WINDOW_MS / 2)),
      attempts: MAX_PUBLIC_RESPONSES_PER_WINDOW,
    };
    await prisma.authAttemptLimit.upsert({
      where: { key: rateLimitKey },
      create: { key: rateLimitKey, ...limit },
      update: limit,
    });

    const limited = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: publicSurvey.versionId, snapshotToken: publicSurvey.snapshotToken, answers: { rating: 3, comment: "Límite" } },
      extraHeaders: { "x-forwarded-for": "198.51.100.1", "x-real-ip": "198.51.100.1" },
    }), tokenContext(tag.token));
    assert.equal(limited.status, 429);
    assert.equal((await prisma.authAttemptLimit.findUniqueOrThrow({ where: { key: rateLimitKey } })).attempts, MAX_PUBLIC_RESPONSES_PER_WINDOW + 1);

    const viewerPatch = await updateTag(request(`/api/v1/tenant/nfc-tags/${tag.id}`, viewerASession.token, {
      method: "PATCH",
      body: { active: false },
    }), tagContext(tag.id));
    assert.equal(viewerPatch.status, 403);

    const originalOrigin = process.env.APP_ORIGIN;
    try {
      process.env.APP_ORIGIN = "https://misconfigured.example/path";
      const invalidOrigin = await updateTag(request(`/api/v1/tenant/nfc-tags/${tag.id}`, adminASession.token, {
        method: "PATCH",
        body: { active: false },
        origin: "https://misconfigured.example",
      }), tagContext(tag.id));
      assert.equal(invalidOrigin.status, 503);
      assert.equal((await prisma.nfcTag.findUniqueOrThrow({ where: { id: tag.id } })).active, true);
    } finally {
      if (originalOrigin === undefined) delete process.env.APP_ORIGIN;
      else process.env.APP_ORIGIN = originalOrigin;
    }

    const inactive = await updateTag(request(`/api/v1/tenant/nfc-tags/${tag.id}`, adminASession.token, {
      method: "PATCH",
      body: { active: false },
    }), tagContext(tag.id));
    assert.equal(inactive.status, 200);
    assert.equal((await getPublicSurvey(request(`/api/v1/public/tags/${tag.token}`), tokenContext(tag.token))).status, 404);
    assert.equal((await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: publicSurvey.versionId, snapshotToken: publicSurvey.snapshotToken, answers: { rating: 3, comment: "Inactiva" } },
    }), tokenContext(tag.token))).status, 404);

    const crossTenantPatch = await updateTag(request(`/api/v1/tenant/nfc-tags/${tag.id}`, ownerBSession.token, {
      method: "PATCH",
      body: { active: true },
    }), tagContext(tag.id));
    assert.equal(crossTenantPatch.status, 404);

    const draftCreate = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
      method: "POST",
      body: {},
    }));
    assert.equal(draftCreate.status, 201);
    const draftFormId = (await draftCreate.json() as { form: { id: string } }).form.id;
    tenantAFormIds.push(draftFormId);
    const draftTagResponse = await createTag(request("/api/v1/tenant/nfc-tags", ownerASession.token, {
      method: "POST",
      body: { formId: draftFormId },
    }));
    assert.equal(draftTagResponse.status, 404);

    const unpublishedToken = createSurveyToken();
    const unpublishedTag = await prisma.nfcTag.create({
      data: { tenantId: tenantA.id, formId: draftFormId, token: unpublishedToken },
    });
    tagIds.push(unpublishedTag.id);
    const legacyTagSurveyResponse = await getPublicSurvey(
      request(`/api/v1/public/tags/${unpublishedToken}`),
      tokenContext(unpublishedToken),
    );
    assert.equal(legacyTagSurveyResponse.status, 200);
    const legacyTagSurvey = (await legacyTagSurveyResponse.json() as {
      survey: { versionId: string; snapshotToken: string };
    }).survey;
    const draftResponse = await createPublicResponse(request(`/api/v1/public/tags/${unpublishedToken}/responses`, undefined, {
      method: "POST",
      body: {
        versionId: legacyTagSurvey.versionId,
        snapshotToken: legacyTagSurvey.snapshotToken,
        answers: { rating: 5, comment: "Enlace legado" },
      },
    }), tokenContext(unpublishedToken));
    assert.equal(draftResponse.status, 201);
  });

  await t.test("activates one published form, keeps legacy QR links and accepts a saved snapshot after switching", async () => {
    assert.ok(tenantAFormId);
    assert.ok(legacyTag);
    const formAId = tenantAFormId;
    const tag = legacyTag;
    const responseLimitKey = createHash("sha256").update(`survey-response\0${tag.id}`).digest("hex");
    await prisma.authAttemptLimit.deleteMany({ where: { key: responseLimitKey } });
    const reactivatedTag = await updateTag(request(`/api/v1/tenant/nfc-tags/${tag.id}`, adminASession.token, {
      method: "PATCH",
      body: { active: true },
    }), tagContext(tag.id));
    assert.equal(reactivatedTag.status, 200);

    const initialFormsResponse = await getForms(request("/api/v1/tenant/forms", ownerASession.token));
    const initialForms = await initialFormsResponse.json() as { activeFormId: string | null };
    assert.equal(initialForms.activeFormId, formAId);

    const firstActivation = await activateForm(request(`/api/v1/tenant/forms/${formAId}/activate`, ownerASession.token, {
      method: "POST",
      body: {},
    }), formContext(formAId));
    assert.equal(firstActivation.status, 200);
    assert.equal((await firstActivation.json() as { activeFormId: string }).activeFormId, formAId);

    const secondFormResponse = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
      method: "POST",
      body: {},
    }));
    assert.equal(secondFormResponse.status, 201);
    const secondFormId = (await secondFormResponse.json() as { form: { id: string } }).form.id;
    tenantAFormIds.push(secondFormId);
    const draftActivation = await activateForm(request(`/api/v1/tenant/forms/${secondFormId}/activate`, ownerASession.token, {
      method: "POST",
      body: {},
    }), formContext(secondFormId));
    assert.equal(draftActivation.status, 404);
    const secondFormEdit = await updateForm(request(`/api/v1/tenant/forms/${secondFormId}`, ownerASession.token, {
      method: "PUT",
      body: { definition: publishableDefinition("Encuesta B") },
    }), formContext(secondFormId));
    assert.equal(secondFormEdit.status, 200);
    const secondFormPublish = await publishForm(request(`/api/v1/tenant/forms/${secondFormId}/publish`, ownerASession.token, {
      method: "POST",
      body: {},
    }), formContext(secondFormId));
    assert.equal(secondFormPublish.status, 200);
    const secondVersionId = (await secondFormPublish.json() as {
      form: { latestVersion: { id: string } };
    }).form.latestVersion.id;

    const unauthenticatedActivation = await activateForm(request(`/api/v1/tenant/forms/${secondFormId}/activate`, undefined, {
      method: "POST",
      body: {},
    }), formContext(secondFormId));
    assert.equal(unauthenticatedActivation.status, 401);
    const viewerActivation = await activateForm(request(`/api/v1/tenant/forms/${secondFormId}/activate`, viewerASession.token, {
      method: "POST",
      body: {},
    }), formContext(secondFormId));
    assert.equal(viewerActivation.status, 403);
    const crossTenantActivation = await activateForm(request(`/api/v1/tenant/forms/${formAId}/activate`, ownerBSession.token, {
      method: "POST",
      body: {},
    }), formContext(formAId));
    assert.equal(crossTenantActivation.status, 404);
    const missingActiveTenantActivation = await activateForm(request(`/api/v1/tenant/forms/${secondFormId}/activate`, noSelectionSession.token, {
      method: "POST",
      body: {},
    }), formContext(secondFormId));
    assert.equal(missingActiveTenantActivation.status, 409);

    const beforeSwitch = await getPublicSurvey(request(`/api/v1/public/tags/${tag.token}`), tokenContext(tag.token));
    assert.equal(beforeSwitch.status, 200);
    const snapshotA = (await beforeSwitch.json() as {
      survey: { versionId: string; snapshotToken: string };
    }).survey;
    const formA = (await prisma.form.findUniqueOrThrow({ where: { id: formAId }, include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } } }));
    assert.equal(snapshotA.versionId, formA.versions[0]?.id);

    const switched = await activateForm(request(`/api/v1/tenant/forms/${secondFormId}/activate`, adminASession.token, {
      method: "POST",
      body: {},
    }), formContext(secondFormId));
    assert.equal(switched.status, 200);
    assert.equal((await switched.json() as { activeFormId: string }).activeFormId, secondFormId);

    const afterSwitch = await getPublicSurvey(request(`/api/v1/public/tags/${tag.token}`), tokenContext(tag.token));
    assert.equal(afterSwitch.status, 200);
    const currentSurvey = (await afterSwitch.json() as {
      survey: { versionId: string; snapshotToken: string; definition: { title: string } };
    }).survey;
    assert.equal(currentSurvey.versionId, secondVersionId);
    assert.equal(currentSurvey.definition.title, "Encuesta B");
    assert.equal((await prisma.nfcTag.findUniqueOrThrow({ where: { id: tag.id } })).formId, formAId);
    assert.equal(tag.url, `${canonicalOrigin}/s/t/${tag.token}`);

    const submittedSnapshotA = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: {
        versionId: snapshotA.versionId,
        snapshotToken: snapshotA.snapshotToken,
        answers: { rating: 4, comment: "Abrí A antes del cambio" },
      },
    }), tokenContext(tag.token));
    assert.equal(submittedSnapshotA.status, 201);
    const historicalResponse = await prisma.response.findFirstOrThrow({
      where: { tagId: tag.id, versionId: snapshotA.versionId },
    });
    assert.equal(historicalResponse.formId, formAId);
    assert.equal(historicalResponse.versionId, snapshotA.versionId);

    const expiredSnapshot = createSurveySnapshotToken({
      tagId: tag.id,
      tenantId: tenantA.id,
      formId: secondFormId,
      versionId: secondVersionId,
    }, new Date(Date.now() - 1_000));
    const expiredSubmission = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: secondVersionId, snapshotToken: expiredSnapshot, answers: { rating: 3, comment: "Vencida" } },
    }), tokenContext(tag.token));
    assert.equal(expiredSubmission.status, 409);
    assert.equal((await expiredSubmission.json() as { code: string }).code, "SNAPSHOT_EXPIRED");

    const separatorIndex = currentSurvey.snapshotToken.indexOf(".");
    const signatureStart = separatorIndex + 1;
    const signature = currentSurvey.snapshotToken.slice(signatureStart);
    const tamperedSnapshot = `${currentSurvey.snapshotToken.slice(0, signatureStart)}${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
    const tamperedSubmission = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: secondVersionId, snapshotToken: tamperedSnapshot, answers: { rating: 3, comment: "Manipulada" } },
    }), tokenContext(tag.token));
    assert.equal(tamperedSubmission.status, 409);
    assert.equal((await tamperedSubmission.json() as { code: string }).code, "SNAPSHOT_INVALID");

    const wrongVersionSubmission = await createPublicResponse(request(`/api/v1/public/tags/${tag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: snapshotA.versionId, snapshotToken: currentSurvey.snapshotToken, answers: { rating: 4, comment: "Versión discordante" } },
    }), tokenContext(tag.token));
    assert.equal(wrongVersionSubmission.status, 409);
    assert.equal((await wrongVersionSubmission.json() as { code: string }).code, "SNAPSHOT_INVALID");

    const secondTagResponse = await createTag(request("/api/v1/tenant/nfc-tags", ownerASession.token, {
      method: "POST",
      body: { formId: secondFormId },
    }));
    assert.equal(secondTagResponse.status, 201);
    const secondTag = (await secondTagResponse.json() as { tag: { id: string; token: string } }).tag;
    tagIds.push(secondTag.id);
    const wrongTagSubmission = await createPublicResponse(request(`/api/v1/public/tags/${secondTag.token}/responses`, undefined, {
      method: "POST",
      body: { versionId: secondVersionId, snapshotToken: currentSurvey.snapshotToken, answers: { rating: 4, comment: "Otro tag" } },
    }), tokenContext(secondTag.token));
    assert.equal(wrongTagSubmission.status, 409);
    assert.equal((await wrongTagSubmission.json() as { code: string }).code, "SNAPSHOT_INVALID");

    const tagsAfterSwitch = (await (await getTags(request("/api/v1/tenant/nfc-tags", ownerASession.token))).json() as {
      tags: Array<{ id: string; token: string; formId: string }>;
    }).tags;
    assert.equal(tagsAfterSwitch.find(({ id }) => id === tag.id)?.token, tag.token);
    assert.equal(tagsAfterSwitch.find(({ id }) => id === tag.id)?.formId, formAId);

    const paused = await updateTag(request(`/api/v1/tenant/nfc-tags/${tag.id}`, adminASession.token, {
      method: "PATCH",
      body: { active: false },
    }), tagContext(tag.id));
    assert.equal(paused.status, 200);
    assert.equal((await getPublicSurvey(request(`/api/v1/public/tags/${tag.token}`), tokenContext(tag.token))).status, 404);
  });

  await t.test("copies complete or selected question sets with fresh IDs and no response history", async () => {
    assert.ok(tenantBFormId);
    type CopyDefinition = {
      title: string;
      description: string;
      thankYouMessage: string;
      questions: Array<{
        id: string;
        type: string;
        label: string;
        required: boolean;
        metric?: string;
        options?: Array<{ id: string; label: string }>;
      }>;
    };
    const definition: CopyDefinition = {
      title: "Encuesta de origen",
      description: "Descripción original",
      thankYouMessage: "Gracias por completar el original.",
      questions: [
        { id: "q-rating", type: "RATING", label: "Calificación", required: true, metric: "SATISFACTION" },
        {
          id: "q-choice",
          type: "SINGLE_CHOICE",
          label: "¿Qué prefieres?",
          required: true,
          options: [{ id: "option-a", label: "Opción A" }, { id: "option-b", label: "Opción B" }],
        },
        { id: "q-comment", type: "TEXT", label: "Comentario", required: false },
      ],
    };
    const sourceResponse = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
      method: "POST",
      body: {},
    }));
    assert.equal(sourceResponse.status, 201);
    const sourceId = (await sourceResponse.json() as { form: { id: string } }).form.id;
    tenantAFormIds.push(sourceId);
    const sourceEdit = await updateForm(request(`/api/v1/tenant/forms/${sourceId}`, ownerASession.token, {
      method: "PUT",
      body: { definition },
    }), formContext(sourceId));
    assert.equal(sourceEdit.status, 200);
    const sourcePublish = await publishForm(request(`/api/v1/tenant/forms/${sourceId}/publish`, ownerASession.token, {
      method: "POST",
      body: {},
    }), formContext(sourceId));
    assert.equal(sourcePublish.status, 200);
    const sourceVersionId = (await sourcePublish.json() as { form: { latestVersion: { id: string } } }).form.latestVersion.id;
    const sourceTagResponse = await createTag(request("/api/v1/tenant/nfc-tags", ownerASession.token, {
      method: "POST",
      body: { formId: sourceId },
    }));
    assert.equal(sourceTagResponse.status, 201);
    const sourceTag = (await sourceTagResponse.json() as { tag: { id: string } }).tag;
    tagIds.push(sourceTag.id);
    await prisma.response.create({
      data: {
        tenantId: tenantA.id,
        formId: sourceId,
        versionId: sourceVersionId,
        tagId: sourceTag.id,
        answers: { "q-rating": 5, "q-choice": "option-a", "q-comment": "Solo en origen" },
      },
    });

    const fullCopyResponse = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
      method: "POST",
      body: { copyFromFormId: sourceId },
    }));
    assert.equal(fullCopyResponse.status, 201);
    const fullCopy = (await fullCopyResponse.json() as {
      form: { id: string; status: string; draftDefinition: CopyDefinition; latestVersion: unknown };
    }).form;
    tenantAFormIds.push(fullCopy.id);
    assert.equal(fullCopy.status, "DRAFT");
    assert.equal(fullCopy.latestVersion, null);
    assert.equal(fullCopy.draftDefinition.title, definition.title);
    assert.equal(fullCopy.draftDefinition.description, definition.description);
    assert.equal(fullCopy.draftDefinition.thankYouMessage, definition.thankYouMessage);
    assert.deepEqual(fullCopy.draftDefinition.questions.map(({ label }) => label), definition.questions.map(({ label }) => label));
    assert.ok(fullCopy.draftDefinition.questions.every((question, index) => question.id !== definition.questions[index]?.id));
    assert.notEqual(fullCopy.draftDefinition.questions[1]?.options?.[0]?.id, definition.questions[1]?.options?.[0]?.id);
    assert.notEqual(fullCopy.draftDefinition.questions[1]?.options?.[1]?.id, definition.questions[1]?.options?.[1]?.id);
    assert.equal(await prisma.formVersion.count({ where: { formId: fullCopy.id } }), 0);
    assert.equal(await prisma.response.count({ where: { formId: fullCopy.id } }), 0);
    assert.equal(await prisma.nfcTag.count({ where: { formId: fullCopy.id } }), 0);

    const partialCopyResponse = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
      method: "POST",
      body: { copyFromFormId: sourceId, questionIds: ["q-comment", "q-choice"] },
    }));
    assert.equal(partialCopyResponse.status, 201);
    const partialCopy = (await partialCopyResponse.json() as {
      form: { id: string; status: string; latestVersion: unknown; draftDefinition: CopyDefinition };
    }).form;
    tenantAFormIds.push(partialCopy.id);
    assert.equal(partialCopy.status, "DRAFT");
    assert.equal(partialCopy.latestVersion, null);
    assert.equal(partialCopy.draftDefinition.title, "Encuesta sin título");
    assert.equal(partialCopy.draftDefinition.description, "");
    assert.equal(partialCopy.draftDefinition.thankYouMessage, "Gracias por compartir tu opinión.");
    assert.deepEqual(partialCopy.draftDefinition.questions.map(({ label }) => label), ["¿Qué prefieres?", "Comentario"]);
    assert.ok(partialCopy.draftDefinition.questions.every((question) => question.id !== "q-choice" && question.id !== "q-comment"));
    assert.notEqual(partialCopy.draftDefinition.questions[0]?.options?.[0]?.id, "option-a");
    assert.notEqual(partialCopy.draftDefinition.questions[0]?.options?.[1]?.id, "option-b");
    assert.equal(await prisma.formVersion.count({ where: { formId: partialCopy.id } }), 0);
    assert.equal(await prisma.response.count({ where: { formId: partialCopy.id } }), 0);
    assert.equal(await prisma.nfcTag.count({ where: { formId: partialCopy.id } }), 0);

    const invalidSelections = [
      { copyFromFormId: sourceId, questionIds: [] },
      { copyFromFormId: sourceId, questionIds: ["q-choice", "q-choice"] },
      { copyFromFormId: sourceId, questionIds: ["question-from-another-form"] },
      { copyFromFormId: sourceId, questionIds: Array.from({ length: 21 }, (_, index) => `q-${index}`) },
    ];
    for (const body of invalidSelections) {
      const invalidCopy = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
        method: "POST",
        body,
      }));
      assert.equal(invalidCopy.status, 400);
    }

    const crossTenantCopy = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
      method: "POST",
      body: { copyFromFormId: tenantBFormId },
    }));
    assert.equal(crossTenantCopy.status, 404);
    const viewerCopy = await createForm(request("/api/v1/tenant/forms", viewerASession.token, {
      method: "POST",
      body: { copyFromFormId: sourceId },
    }));
    assert.equal(viewerCopy.status, 403);

    const maxQuestions = Array.from({ length: 20 }, (_, index) => ({
      id: `limit-question-${index}`,
      type: "TEXT",
      label: `Pregunta ${index}`,
      required: false,
    }));
    const maxSourceResponse = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
      method: "POST",
      body: {},
    }));
    assert.equal(maxSourceResponse.status, 201);
    const maxSourceId = (await maxSourceResponse.json() as { form: { id: string } }).form.id;
    tenantAFormIds.push(maxSourceId);
    const maxSourceEdit = await updateForm(request(`/api/v1/tenant/forms/${maxSourceId}`, ownerASession.token, {
      method: "PUT",
      body: {
        definition: {
          title: "Encuesta al límite",
          description: "",
          thankYouMessage: "Gracias",
          questions: maxQuestions,
        },
      },
    }), formContext(maxSourceId));
    assert.equal(maxSourceEdit.status, 200);
    const maxCopyResponse = await createForm(request("/api/v1/tenant/forms", ownerASession.token, {
      method: "POST",
      body: { copyFromFormId: maxSourceId, questionIds: maxQuestions.map(({ id }) => id) },
    }));
    assert.equal(maxCopyResponse.status, 201);
    const maxCopy = (await maxCopyResponse.json() as {
      form: { id: string; draftDefinition: CopyDefinition };
    }).form;
    tenantAFormIds.push(maxCopy.id);
    assert.equal(maxCopy.draftDefinition.questions.length, maxQuestions.length);
  });
});

async function createUser(email: string) {
  return prisma.user.create({ data: { email, passwordHash: "not-a-real-hash", emailVerifiedAt: new Date() } });
}

async function createSession(userId: string, activeTenantId: string | null) {
  const material = createSessionMaterial();
  await prisma.authSession.create({
    data: {
      userId,
      activeTenantId,
      tokenHash: material.tokenHash,
      expiresAt: material.expiresAt,
    },
  });
  return { token: material.token };
}

function request(
  path: string,
  token?: string,
  options: {
    method?: string;
    body?: Record<string, unknown>;
    origin?: string;
    url?: string;
    extraHeaders?: Record<string, string>;
  } = {},
): Request {
  const headers = new Headers(options.extraHeaders);
  headers.set("origin", options.origin ?? canonicalOrigin);
  if (token) headers.set("cookie", `${SESSION_COOKIE_NAME}=${token}`);
  if (options.body) headers.set("content-type", "application/json");
  return new Request(options.url ?? `${applicationOrigin}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
}

function formContext(formId: string) {
  return { params: Promise.resolve({ formId }) };
}

function tagContext(tagId: string) {
  return { params: Promise.resolve({ tagId }) };
}

function tokenContext(token: string) {
  return { params: Promise.resolve({ token }) };
}

function publishableDefinition(title = "¿Cómo fue tu visita?") {
  return {
    title,
    description: "Cuéntanos tu experiencia.",
    thankYouMessage: "Gracias por tu opinión.",
    questions: [
      { id: "rating", type: "RATING", label: "Califica tu visita", required: true, metric: "SATISFACTION" },
      { id: "comment", type: "TEXT", label: "Comentario", required: false },
    ],
  };
}
