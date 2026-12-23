import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

/** Ceiling for base64-encoded 5 MB photo uploads (~6.7M chars + data URL header). */
const MAX_DATA_URL_LENGTH = 7_200_000;

export class UseHintDto {
  @ApiProperty({ description: 'HuntNode id whose optional hint the team is unlocking.' })
  @IsString()
  @MinLength(1)
  nodeId!: string;

  @ApiPropertyOptional({ minLength: 64, maxLength: 64 })
  @IsOptional()
  @IsString()
  @Length(64, 64)
  @Matches(/^[0-9a-f]{64}$/, {
    message: 'guestToken must be 64 lowercase hex characters.',
  })
  guestToken?: string;
}

export class SubmitPhotoProofDto {
  @ApiProperty({ description: 'HuntNode id requiring photo proof.' })
  @IsString()
  @MinLength(1)
  nodeId!: string;

  @ApiProperty({ description: 'Base64 data URL (image/jpeg, image/png, or image/webp, <= 5 MB).' })
  @IsString()
  @MinLength(32)
  @MaxLength(MAX_DATA_URL_LENGTH)
  dataUrl!: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;

  @ApiPropertyOptional({ minLength: 64, maxLength: 64 })
  @IsOptional()
  @IsString()
  @Length(64, 64)
  @Matches(/^[0-9a-f]{64}$/, {
    message: 'guestToken must be 64 lowercase hex characters.',
  })
  guestToken?: string;
}

export class ReviewPhotoSubmissionDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'] })
  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  rejectionReason?: string;
}
