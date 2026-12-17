import { Injectable } from '@nestjs/common';
import { Env, Section } from 'atenv';
import { Transform } from 'class-transformer';
import { IsOptional } from 'class-validator';

class S3Settings {
  @Env('S3_ENDPOINT')
  endpoint: string;

  @IsOptional()
  @Env('S3_REGION')
  region: string;

  @Env('S3_BUCKET_ID')
  bucketId: string;

  @Env('S3_ACCESS_KEY')
  accessKey: string;

  @Env('S3_SECRET_KEY')
  secretKey: string;
}

@Injectable()
export class ConfigService {
  @Env('APP_PORT')
  @Transform(({ value }) => parseInt(value) || 8080)
  port = 8080;

  @Section(() => S3Settings)
  s3: S3Settings;
}
