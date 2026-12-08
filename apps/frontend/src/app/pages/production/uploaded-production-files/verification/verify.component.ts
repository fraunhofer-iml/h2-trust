/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ClipboardModule } from '@angular/cdk/clipboard';
import { CommonModule } from '@angular/common';
import { Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { QueryClient } from '@tanstack/angular-query-experimental';
import { QueryKeyPrefix } from 'apps/frontend/src/app/shared/queries/shared-query-keys';
import { toast } from 'ngx-sonner';
import { ProcessedCsvDto } from '@h2-trust/contracts/dtos';
import { CsvDocumentIntegrityStatus } from '@h2-trust/domain';
import { BaseSheetComponent } from '../../../../layout/sheet/sheet.component';
import { CompactPipe } from '../../../../shared/pipes/compact-pipe';
import { ProductionService } from '../../../../shared/services/production/production.service';
import { VerificationResultStore } from '../../../../shared/store/verification-result.store';

@Component({
  selector: 'app-verify',
  imports: [MatButtonModule, BaseSheetComponent, ClipboardModule, CommonModule, CompactPipe],
  templateUrl: './verify.component.html',
})
export class VerifyComponent {
  protected readonly CsvDocumentIntegrityStatus = CsvDocumentIntegrityStatus;
  disabled = input.required<boolean>();
  file = input.required<ProcessedCsvDto>();

  fileService = inject(ProductionService);
  verificationResultStore = inject(VerificationResultStore);
  private readonly queryClient = inject(QueryClient);

  verifying = false;

  async verify() {
    this.verifying = true;

    try {
      const result = await this.fileService.validateFile(this.file().id);
      this.verificationResultStore.setVerificationResult(this.file().id, result);
      await this.queryClient.invalidateQueries({
        queryKey: [QueryKeyPrefix.UPLOADED_FILES],
      });
    } finally {
      this.verifying = false;
    }
  }

  onCopied(success: boolean, label: string) {
    if (success) {
      toast.success(`${label} copied to clipboard.`);
    }
  }

  openUrl(url: string | null) {
    if (!url) {
      toast.error('Link is not available.');
      return;
    }

    window.open(url, '_blank');
  }

  get result() {
    return this.verificationResultStore.getVerificationResult(this.file().id);
  }
}
