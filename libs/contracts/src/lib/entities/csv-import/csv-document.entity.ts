/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { CsvDocumentDbType } from '@h2-trust/database';
import { CsvContentType, CsvDocumentIntegrityStatus } from '@h2-trust/domain';
import { assertValidEnum } from '@h2-trust/utils';

export class CsvDocumentEntity {
  id: string;
  fileName: string;
  type: CsvContentType;
  startedAt: Date;
  endedAt: Date;
  amount: number;
  transactionHash?: string;
  uploadedBy?: string;
  verificationStatus?: CsvDocumentIntegrityStatus;
  verificationMessage?: string;
  verifiedAt?: Date;
  verifiedTransactionHash?: string;

  constructor(
    id: string,
    fileName: string,
    type: CsvContentType,
    startedAt: Date,
    endedAt: Date,
    amount: number,
    transactionHash?: string,
    uploadedBy?: string,
    verificationStatus?: CsvDocumentIntegrityStatus,
    verificationMessage?: string,
    verifiedAt?: Date,
    verifiedTransactionHash?: string,
  ) {
    this.id = id;
    this.fileName = fileName;
    this.type = type;
    this.startedAt = startedAt;
    this.endedAt = endedAt;
    this.amount = amount;
    this.transactionHash = transactionHash;
    this.uploadedBy = uploadedBy;
    this.verificationStatus = verificationStatus;
    this.verificationMessage = verificationMessage;
    this.verifiedAt = verifiedAt;
    this.verifiedTransactionHash = verifiedTransactionHash;
  }

  static fromDatabase(csvDocument: CsvDocumentDbType): CsvDocumentEntity {
    assertValidEnum(csvDocument.type, CsvContentType, 'CsvContentType');

    return new CsvDocumentEntity(
      csvDocument.id,
      csvDocument.fileName,
      csvDocument.type,
      csvDocument.startedAt,
      csvDocument.endedAt,
      Number(csvDocument.amount),
      csvDocument.transactionHash ?? undefined,
      csvDocument.csvImport?.uploadedBy.company.name,
      csvDocument.verificationStatus ? (csvDocument.verificationStatus as CsvDocumentIntegrityStatus) : undefined,
      csvDocument.verificationMessage ?? undefined,
      csvDocument.verifiedAt ?? undefined,
      csvDocument.verifiedTransactionHash ?? undefined,
    );
  }
}
