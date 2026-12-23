-- INTEGER cannot hold sizes above 2 GiB.
ALTER TABLE "FileIndex" ALTER COLUMN "size" SET DATA TYPE BIGINT;
