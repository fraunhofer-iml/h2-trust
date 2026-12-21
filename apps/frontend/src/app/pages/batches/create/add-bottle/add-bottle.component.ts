/*
 * Copyright Fraunhofer Institute for Material Flow and Logistics
 *
 * Licensed under the Apache License, Version 2.0 (the "License").
 * For details on the licensing terms, see the LICENSE file.
 * SPDX-License-Identifier: Apache-2.0
 */

import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { MatTimepickerModule } from '@angular/material/timepicker';
import { Router, RouterModule } from '@angular/router';
import { injectMutation, injectQuery, QueryClient } from '@tanstack/angular-query-experimental';
import { ComponentsOverviewDto, HydrogenComponentDto, ProcessStepOverviewDto, UserDto } from '@h2-trust/contracts/dtos';
import {
  FuelType,
  MeasurementUnit,
  PowerType,
  ProcessType,
  ProcessTypeToUnitType,
  RfnboType,
  TransportType,
  UnitType,
} from '@h2-trust/domain';
import { FileDragAndDropComponent } from '../../../../layout/drag-and-drop/file-drag-and-drop.component';
import { FileCardComponent } from '../../../../layout/file-card/file-card.component';
import { TypeSelectionComponent } from '../../../../layout/type-selection/type-selection.component';
import { FileTypes } from '../../../../shared/constants/file-types';
import { H2TrustRouterLinks } from '../../../../shared/constants/router-links';
import { H2TrustRoutes } from '../../../../shared/constants/routes';
import { EnumPipe } from '../../../../shared/pipes/enum.pipe';
import { UnitPipe } from '../../../../shared/pipes/unit.pipe';
import { companiesQueryOptions } from '../../../../shared/queries/companies.query';
import { invalidateByQueryPrefixes } from '../../../../shared/queries/query-invalidation';
import { QueryKeyPrefix } from '../../../../shared/queries/shared-query-keys';
import { componentOverviewsQueryOptions } from '../../../../shared/queries/units.query';
import { BottlingService } from '../../../../shared/services/bottling/bottling.service';
import { CompaniesService } from '../../../../shared/services/companies/companies.service';
import { UnitsService } from '../../../../shared/services/units/units.service';
import { handleMutationWithPromiseToast } from '../../../../shared/util/query-error-handler';
import { BottlingForm } from './form';
import { StorageFillingLevelsComponent } from './storage-filling-levels/storage-filling-levels.component';

@Component({
  selector: 'app-add-bottle',
  providers: [provideNativeDateAdapter(), CompaniesService, BottlingService, EnumPipe],
  imports: [
    MatDialogModule,
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    MatInputModule,
    MatFormFieldModule,
    MatTimepickerModule,
    MatDatepickerModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatRadioModule,
    RouterModule,
    EnumPipe,
    FileDragAndDropComponent,
    FileCardComponent,
    TypeSelectionComponent,
    UnitPipe,
    StorageFillingLevelsComponent,
  ],
  templateUrl: './add-bottle.component.html',
})
export class AddBottleComponent {
  router = inject(Router);
  unitsService = inject(UnitsService);
  companiesService = inject(CompaniesService);
  processService = inject(BottlingService);
  enumPipe = inject(EnumPipe);
  private queryClient = inject(QueryClient);

  protected readonly FileTypes = FileTypes;
  protected readonly TransportType = TransportType;
  protected readonly FuelType = FuelType;
  protected readonly MeasurementUnit = MeasurementUnit;
  protected readonly RfnboType = RfnboType;
  protected readonly bottleTypes = [RfnboType.RFNBO_READY, RfnboType.NON_CERTIFIABLE] as const;
  protected readonly H2TrustRouterLinks = H2TrustRouterLinks;

  dateDelimiter: Date = new Date();
  uploadedFiles: File[] = [];
  selectedChartData: ComponentsOverviewDto[] = [];

  ProcessType = ProcessType;
  protected readonly availableProcessTypes = Object.values(ProcessType).filter(
    (type) =>
      type !== ProcessType.WATER_CONSUMPTION &&
      type !== ProcessType.POWER_PRODUCTION &&
      type !== ProcessType.HYDROGEN_PRODUCTION,
  );

  private readonly emissionValidators = [Validators.required, Validators.min(0)];

  private readonly amountWithinPredecessorUnitValidator: ValidatorFn = (control: AbstractControl) => {
    const amount = control.value as number | null | undefined;
    const predecessorUnit = this.bottleFormGroup?.controls.predecessorUnit.value;

    if (amount && predecessorUnit && amount > predecessorUnit.filling) {
      return {
        exceedsAvailableAmount: {
          availableAmount: predecessorUnit.filling,
          requestedAmount: amount,
          unitName: predecessorUnit.name,
        },
      };
    }
    return null;
  };

  protected readonly compareById = (
    a: { id: string } | null | undefined,
    b: { id: string } | null | undefined,
  ): boolean => (a && b ? a.id === b.id : a === b);

  bottleFormGroup: FormGroup<BottlingForm> = new FormGroup({
    date: new FormControl<Date | undefined>(new Date(), Validators.required),
    time: new FormControl<Date | undefined>(new Date(), Validators.required),
    amount: new FormControl<number | undefined>(undefined, [
      Validators.required,
      Validators.min(1),
      this.amountWithinPredecessorUnitValidator,
    ]),
    recipient: new FormControl<UserDto | undefined>(undefined, Validators.required),
    predecessorUnit: new FormControl<ComponentsOverviewDto | undefined>(undefined, Validators.required),
    executingUnit: new FormControl<ComponentsOverviewDto | undefined>(undefined, Validators.required),
    type: new FormControl<'NON_CERTIFIABLE' | 'RFNBO_READY' | undefined>(undefined, Validators.required),
    distance: new FormControl<number | null>(null),
    renewable_power: new FormControl<number | null>(null),
    grid_power: new FormControl<number | null>(null),
    compressed_air: new FormControl<number | null>(null),
    nitrogen: new FormControl<number | null>(null),
    processType: new FormControl<ProcessType | null>(null, Validators.required),
  });

  ngOnInit() {
    invalidateByQueryPrefixes(this.queryClient, [QueryKeyPrefix.COMPONENT_OVERVIEW]);
  }

  hydrogenStorageQuery = injectQuery(() => componentOverviewsQueryOptions(this.unitsService));

  recipientsQuery = injectQuery(() => companiesQueryOptions(this.companiesService));

  mutation = injectMutation(() => ({
    mutationFn: async (dto: FormData) => {
      await handleMutationWithPromiseToast<ProcessStepOverviewDto>(
        this.processService.createBottleBatch(dto),
        'Successfully created',
      );

      await this.queryClient.invalidateQueries({
        queryKey: [QueryKeyPrefix.UNITS, UnitType.HYDROGEN_STORAGE],
      });

      await this.queryClient.invalidateQueries({
        queryKey: [QueryKeyPrefix.BOTTLING],
      });

      await this.queryClient.invalidateQueries({
        queryKey: [QueryKeyPrefix.BATCHES],
      });

      await this.queryClient.invalidateQueries({
        queryKey: ['process-step-activity'],
      });

      await this.router.navigateByUrl(H2TrustRoutes.BATCHES);
    },
  }));

  constructor() {
    this.bottleFormGroup.controls.processType.valueChanges.subscribe(() => {
      this.bottleFormGroup.controls.executingUnit.reset();
      this.updateEmissionValidators();
    });

    this.bottleFormGroup.controls.executingUnit.valueChanges.subscribe(() => {
      this.updateEmissionValidators();
    });

    this.bottleFormGroup.controls.amount.valueChanges.subscribe(() => {
      this.bottleFormGroup.controls.type.reset();
    });

    this.bottleFormGroup.controls.predecessorUnit.valueChanges.subscribe((unit) => {
      this.updateSelectedChartData(unit);
      this.bottleFormGroup.controls.type.reset();
      this.bottleFormGroup.controls.amount.updateValueAndValidity({ emitEvent: false });
    });
  }

  get bottleTypeControl() {
    return this.bottleFormGroup.controls.type as FormControl<RfnboType | undefined>;
  }

  getNonEmptyUnits() {
    if (!this.hydrogenStorageQuery || !this.hydrogenStorageQuery.data()) {
      return [];
    }
    return this.hydrogenStorageQuery.data()!.filter((component) => component.filling > 0);
  }

  getUnitsForSelectedProcessType() {
    if (!this.hydrogenStorageQuery || !this.hydrogenStorageQuery.data()) {
      return [];
    }
    const selectedProcessType: ProcessType = this.bottleFormGroup.controls.processType.value as ProcessType;
    const selectedUnitType: UnitType = ProcessTypeToUnitType[selectedProcessType];
    return this.hydrogenStorageQuery.data()!.filter((component) => component.unitType === selectedUnitType);
  }

  isHydrogenTrailerTransport() {
    const isTrailerTransport =
      this.bottleFormGroup.controls.executingUnit.value?.unitDetailsType == TransportType.TRAILER;
    const isHydrogenTransportation =
      this.bottleFormGroup.controls.processType.value === ProcessType.HYDROGEN_TRANSPORTATION;
    return isHydrogenTransportation && isTrailerTransport;
  }

  removeFile(file: File): void {
    this.uploadedFiles = this.uploadedFiles.filter((uploadedFile: File) => uploadedFile !== file);
  }

  createBottleData() {
    const data = new FormData();

    if (this.uploadedFiles)
      for (const file of this.uploadedFiles) {
        data.append('files', file);
      }

    data.append('amount', this.bottleFormGroup.value?.amount?.toString() ?? '');
    data.append('processType', this.bottleFormGroup.value?.processType?.toString() ?? '');
    data.append('recipient', this.bottleFormGroup.value.recipient?.id ?? '');
    data.append('filledAt', this.createTimestamp().toISOString());
    data.append('recordedBy', '');
    data.append('executingUnitId', this.bottleFormGroup.value?.executingUnit?.id.toString() ?? '');
    data.append('predecessorUnitId', this.bottleFormGroup.value?.predecessorUnit?.id.toString() ?? '');

    const processStepDetails = {
      rfnboType: this.bottleFormGroup.value.type ?? RfnboType.NON_CERTIFIABLE,
      productionPowerType: PowerType.NOT_SPECIFIED,
      usedRenewablePower: this.bottleFormGroup.value.renewable_power ?? 0,
      usedGridPower: this.bottleFormGroup.value.grid_power ?? 0,
      distance: this.bottleFormGroup.value.distance ?? 0,
      wasteWater: 0,
      resinConsumption: 0,
      compressedAir: this.bottleFormGroup.value.compressed_air ?? 0,
      nitrogenConsumption: this.bottleFormGroup.value.nitrogen ?? 0,
    };
    data.append('details', JSON.stringify(processStepDetails));
    this.mutation.mutate(data);
  }

  private createTimestamp() {
    const dateValue = this.bottleFormGroup.controls['date']?.value;
    const timeValue = this.bottleFormGroup.controls['time']?.value;

    if (!dateValue || !timeValue) {
      throw new Error('No Date and/or Time Found');
    }

    const pickedDate = new Date(dateValue);
    const pickedTimeAsDate = new Date(timeValue);

    pickedDate.setHours(pickedTimeAsDate.getHours());
    pickedDate.setMinutes(pickedTimeAsDate.getMinutes());

    return pickedDate;
  }

  private updateEmissionValidators(): void {
    const processType = this.bottleFormGroup.controls.processType.value;
    const needsPower =
      processType === ProcessType.HYDROGEN_COMPRESSION ||
      processType === ProcessType.HYDROGEN_BOTTLING ||
      processType === ProcessType.HYDROGEN_END_USE;
    const needsGases = processType === ProcessType.HYDROGEN_BOTTLING || processType === ProcessType.HYDROGEN_END_USE;

    const requiredFields = {
      distance: this.isHydrogenTrailerTransport(),
      renewable_power: needsPower,
      grid_power: needsPower,
      compressed_air: needsGases,
      nitrogen: needsGases,
    };

    for (const [name, required] of Object.entries(requiredFields) as [keyof typeof requiredFields, boolean][]) {
      const control = this.bottleFormGroup.controls[name];
      if (required) {
        control.setValidators(this.emissionValidators);
      } else {
        control.clearValidators();
        control.setValue(null, { emitEvent: false });
      }
      control.updateValueAndValidity({ emitEvent: false });
    }
  }

  private updateSelectedChartData(unit: ComponentsOverviewDto | null | undefined): void {
    this.selectedChartData = unit ? [unit] : [];
  }

  displayComposition(hydrogenComposition: HydrogenComponentDto[]) {
    const sum = hydrogenComposition.reduce((a, b) => a + b.amount, 0);
    return hydrogenComposition.map(
      (c) => ` ${this.enumPipe.transform(c.rfnboType, 'rfnboType')} (${((c.amount * 100) / sum).toFixed(2)} %)`,
    );
  }

  isAmountAvailable(requestedAmount: number | null, hydrogenComposition: HydrogenComponentDto[]) {
    if (!requestedAmount) return false;
    const rfnboAmount = this.getAvailableGreenAmount(hydrogenComposition);
    return requestedAmount <= rfnboAmount;
  }

  rfnboDisabledTypes(hydrogenComposition: HydrogenComponentDto[]) {
    const amount = this.bottleFormGroup.value.amount;
    if (this.isAmountAvailable(amount ?? null, hydrogenComposition)) {
      return [];
    }

    return [RfnboType.RFNBO_READY];
  }

  rfnboDescriptions(hydrogenComposition: HydrogenComponentDto[]) {
    return {
      [RfnboType.RFNBO_READY]: `The bottling will contain RFNBO ready hydrogen only. Available amount: ${this.getAvailableGreenAmount(
        hydrogenComposition,
      ).toFixed(2)} kg`,
      [RfnboType.NON_CERTIFIABLE]: `The composition of the filling will correspond to the hydrogen composition of the selected storage unit: ${this.displayComposition(
        hydrogenComposition,
      )}.`,
    };
  }

  getAvailableGreenAmount(hydrogenComposition: HydrogenComponentDto[]) {
    return hydrogenComposition.find((item) => item.rfnboType == RfnboType.RFNBO_READY)?.amount ?? 0;
  }
}
