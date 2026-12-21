/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTimepickerModule } from '@angular/material/timepicker';
import { Router, RouterModule } from '@angular/router';
import { injectMutation, injectQuery, QueryClient } from '@tanstack/angular-query-experimental';
import { toast } from 'ngx-sonner';
import { AccountingPeriodMatchingResultDto } from '@h2-trust/contracts/dtos';
import { BatchType, CsvContentType } from '@h2-trust/domain';
import { FileDragAndDropComponent } from '../../../../layout/drag-and-drop/file-drag-and-drop.component';
import { TypeSelectionComponent } from '../../../../layout/type-selection/type-selection.component';
import { FileTypes } from '../../../../shared/constants/file-types';
import { H2TrustRouterLinks } from '../../../../shared/constants/router-links';
import { UploadFlowAction } from '../../../../shared/constants/upload-flow-action.enum';
import { FileSizePipe } from '../../../../shared/pipes/file-size.pipe';
import { invalidateByQueryPrefixes } from '../../../../shared/queries/query-invalidation';
import { QueryKeyPrefix } from '../../../../shared/queries/shared-query-keys';
import {
  hydrogenProductionUnitsQueryOptions,
  powerProductionUnitsQueryOptions,
} from '../../../../shared/queries/units.query';
import { CompaniesService } from '../../../../shared/services/companies/companies.service';
import { PowerPurchaseAgreementService } from '../../../../shared/services/power-purchase-agreement/power-purchase-agreement.service';
import { ProductionService } from '../../../../shared/services/production/production.service';
import { UnitsService } from '../../../../shared/services/units/units.service';
import { UserRolesStore } from '../../../../shared/store/user-role.store';
import { minFormArrayLength } from '../../../../shared/util/form-array-length.validator';
import { checkCsvHeader } from './csv-header.util';
import { FileForm } from './file-upload.form';
import { LoadingModalComponent } from './loading-modal/loading-modal.component';
import { ModalData } from './loading-modal/modal-data.model';

@Component({
  selector: 'app-add-production-data',
  providers: [provideNativeDateAdapter(), CompaniesService, ProductionService, PowerPurchaseAgreementService],
  imports: [
    MatDialogModule,
    ReactiveFormsModule,
    FormsModule,
    MatInputModule,
    MatFormFieldModule,
    MatTimepickerModule,
    MatDatepickerModule,
    MatButtonToggleModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    RouterModule,
    FileDragAndDropComponent,
    TypeSelectionComponent,
    CommonModule,
    FileSizePipe,
  ],
  templateUrl: './add-production-data.component.html',
})
export class AddProductionDataComponent {
  protected readonly H2TrustRouterLinks = H2TrustRouterLinks;
  protected readonly FileTypes = FileTypes;
  protected readonly CsvContentType = CsvContentType;

  availableUnitTypes: CsvContentType[] = [CsvContentType.HYDROGEN, CsvContentType.POWER];

  productionService = inject(ProductionService);
  router = inject(Router);
  unitsService = inject(UnitsService);
  roles = inject(UserRolesStore);
  loadingModal = inject(MatDialog);
  private queryClient = inject(QueryClient);

  hydrogenProductionUnitsQuery = injectQuery(() => hydrogenProductionUnitsQueryOptions(this.unitsService));
  powerProductionUnitsQuery = injectQuery(() => powerProductionUnitsQueryOptions(this.unitsService));

  queries = {
    [BatchType.POWER]: this.powerProductionUnitsQuery,
    [BatchType.HYDROGEN]: this.hydrogenProductionUnitsQuery,
  };

  selectedTypeControl = new FormControl<CsvContentType | undefined>(undefined);
  selectedType$ = toSignal(this.selectedTypeControl.valueChanges);

  type = computed(() => {
    if (this.roles.isPowerProducer() && !this.roles.isHydrogenProducer()) return CsvContentType.POWER;
    if (!this.roles.isPowerProducer() && this.roles.isHydrogenProducer()) return CsvContentType.HYDROGEN;
    return this.selectedType$();
  });

  form = new FormGroup({
    files: new FormArray<FileForm>([], [minFormArrayLength(1), Validators.required]),
  });

  modalRef: MatDialogRef<LoadingModalComponent> | undefined;

  mutation = injectMutation<AccountingPeriodMatchingResultDto, HttpErrorResponse, FormData>(() => ({
    mutationFn: (data: FormData) => this.productionService.uploadCsv(data),
    onSuccess: async () => {
      await invalidateByQueryPrefixes(this.queryClient, [
        QueryKeyPrefix.PENDING_HYDROGEN_PRODUCTIONS,
        QueryKeyPrefix.PENDING_POWER_PRODUCTIONS,
        QueryKeyPrefix.UPLOADED_FILES,
      ]);
    },
  }));

  constructor() {
    this.form.updateValueAndValidity();
  }

  get files() {
    return this.form.get('files') as FormArray<FileForm>;
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
  }

  submit() {
    const fileForms = this.form.controls.files.controls;
    if (fileForms.length === 0) return;

    const data = this.createFormData();

    this.mutation.reset();

    this.openDialog(fileForms[0].controls.type.value);

    this.mutation.mutate(data);
  }

  removeFile(index: number, formArray: FormArray<FileForm>) {
    formArray.removeAt(index);
    formArray.updateValueAndValidity();
  }

  async addFileFormWithUnit(file: File, formArray: FormArray<FileForm>) {
    const type = this.type();
    if (!type) return;

    const isDuplicate = formArray.controls.some((control) => {
      const existing = control.controls.file.value;
      return existing?.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified;
    });
    if (isDuplicate) {
      toast.error('File already added', { description: `"${file.name}" is already in the list.` });
      return;
    }

    if (!(await this.hasValidHeader(file, type))) return;

    // Each file keeps the type that was selected when it was added,
    // so hydrogen and power files can be uploaded together.
    const fileForm: FileForm = new FormGroup({
      file: new FormControl<File | null>(file),
      unitId: new FormControl<string | null>(null, Validators.required),
      type: new FormControl<CsvContentType>(type, { nonNullable: true }),
    });
    formArray.push(fileForm);
  }

  /**
   * Checks the header row against the selected type before the file is added. Without this check, a
   * power file added while "Hydrogen" was selected only fails in the backend after submitting
   * ("Missing required column: power"), without telling which file is affected.
   */
  private async hasValidHeader(file: File, type: CsvContentType): Promise<boolean> {
    let headerText: string;
    try {
      // The header row is at the start; no need to read large files completely.
      headerText = await file.slice(0, 64 * 1024).text();
    } catch {
      // Not readable here: the backend validates the file anyway.
      return true;
    }

    const { columns, missing, likelyType } = checkCsvHeader(headerText, type);
    const found = columns.length > 0 ? columns.join(', ') : 'none';
    const canSwitchType = this.roles.isPowerProducer() && this.roles.isHydrogenProducer();

    if (likelyType && canSwitchType) {
      const typeLabel = (t: CsvContentType) => (t === CsvContentType.POWER ? 'Power' : 'Hydrogen');
      toast.error(`This looks like ${typeLabel(likelyType).toLowerCase()} data`, {
        description: `"${file.name}" (columns: ${found}) does not match the selected type "${typeLabel(type)}". Please select "${typeLabel(likelyType)}" first and add the file again.`,
      });
      return false;
    }

    if (missing.length > 0) {
      toast.error('Missing required columns', {
        description: `"${file.name}" is missing: ${missing.join(', ')}. Found columns: ${found}.`,
      });
      return false;
    }

    return true;
  }

  private createFormData() {
    const data = new FormData();
    const fileForms = this.form.controls.files.controls;

    // Fallback type for the backend; the actual type per file is sent in csvContentTypes.
    data.append('csvContentType', fileForms[0].controls.type.value);

    const timeZone = this.getTimeZone();
    data.append('timeZone', timeZone);

    fileForms.forEach((control) => {
      const file: File | null = control.controls.file.value;
      const unitId = control.controls.unitId.value;
      const type = control.controls.type.value;

      if (file && unitId) {
        data.append('files', file);
        data.append('unitIds', unitId);
        data.append('csvContentTypes', type);
      }
    });

    return data;
  }

  private getTimeZone() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  private openDialog(type: CsvContentType) {
    const data: ModalData = { err: this.mutation.error, data: this.mutation.data, type };

    this.modalRef = this.loadingModal.open(LoadingModalComponent, {
      disableClose: true,
      data,
    });

    this.modalRef.afterClosed().subscribe((action: UploadFlowAction) => this.onDialogClosed(action));
  }

  private onDialogClosed(action: UploadFlowAction) {
    switch (action) {
      case UploadFlowAction.NEXT_UPLOAD:
        this.mutation.reset();
        this.form.controls.files.clear();
        this.selectedTypeControl.reset();
        break;

      case UploadFlowAction.FIX_REQUIRED:
        this.mutation.reset();
        break;

      case UploadFlowAction.EXIT:
        this.router.navigate(['/production/files']);
        break;
    }
  }
}
