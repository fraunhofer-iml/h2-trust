/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { CsvDocumentEntity } from '@h2-trust/contracts/entities';
import { CsvContentType, CsvDocumentIntegrityStatus } from '@h2-trust/domain';

export class ProcessedCsvDto {
  id: string;
  url: string;
  name: string;
  uploadedBy: string; // company name
  startedAt: Date;
  endedAt: Date;
  csvContentType: CsvContentType;
  amount: number;
  verifiable: boolean;
  verificationStatus?: CsvDocumentIntegrityStatus;
  verificationMessage?: string;
  verifiedAt?: Date;

  constructor(
    id: string,
    url: string,
    name: string,
    uploadedBy: string,
    startedAt: Date,
    endedAt: Date,
    csvContentType: CsvContentType,
    amount: number,
    verifiable: boolean,
    verificationStatus?: CsvDocumentIntegrityStatus,
    verificationMessage?: string,
    verifiedAt?: Date,
  ) {
    this.id = id;
    this.url = url;
    this.name = name;
    this.uploadedBy = uploadedBy;
    this.startedAt = startedAt;
    this.endedAt = endedAt;
    this.csvContentType = csvContentType;
    this.amount = amount;
    this.verifiable = verifiable;
    this.verificationStatus = verificationStatus;
    this.verificationMessage = verificationMessage;
    this.verifiedAt = verifiedAt;
  }

  static fromEntity(entity: CsvDocumentEntity, storageUrl: string): ProcessedCsvDto {
    return new ProcessedCsvDto(
      entity.id,
      `${storageUrl}/${entity.fileName}`,
      entity.fileName,
      entity.uploadedBy ?? 'Unknown Company',
      entity.startedAt,
      entity.endedAt,
      entity.type,
      entity.amount,
      Boolean(entity.transactionHash),
      entity.verificationStatus,
      entity.verificationMessage,
      entity.verifiedAt,
    );
  }
}
