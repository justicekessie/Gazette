-- CreateTable
CREATE TABLE "LawWork" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "shortTitle" TEXT NOT NULL,
    "citation" TEXT NOT NULL,
    "frbr" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LawWork_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LawVersion" (
    "id" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "asAtLabel" TEXT NOT NULL,
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sourceSha256" TEXT NOT NULL,
    "sourceNote" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "importedById" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" TEXT,
    "reviewedByName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,

    CONSTRAINT "LawVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LawProvision" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "eid" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "num" TEXT,
    "heading" TEXT,
    "parentEid" TEXT,
    "blocks" TEXT NOT NULL,
    "text" TEXT NOT NULL,

    CONSTRAINT "LawProvision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LawCorrection" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "eid" TEXT NOT NULL,
    "blockIndex" INTEGER NOT NULL,
    "before" TEXT NOT NULL,
    "after" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "byId" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LawCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LawWork_slug_key" ON "LawWork"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "LawWork_frbr_key" ON "LawWork"("frbr");

-- CreateIndex
CREATE UNIQUE INDEX "LawVersion_workId_sourceSha256_key" ON "LawVersion"("workId", "sourceSha256");

-- CreateIndex
CREATE INDEX "LawProvision_versionId_order_idx" ON "LawProvision"("versionId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "LawProvision_versionId_eid_key" ON "LawProvision"("versionId", "eid");

-- CreateIndex
CREATE INDEX "LawCorrection_versionId_eid_idx" ON "LawCorrection"("versionId", "eid");

-- AddForeignKey
ALTER TABLE "LawVersion" ADD CONSTRAINT "LawVersion_workId_fkey" FOREIGN KEY ("workId") REFERENCES "LawWork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LawProvision" ADD CONSTRAINT "LawProvision_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "LawVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LawCorrection" ADD CONSTRAINT "LawCorrection_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "LawVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
