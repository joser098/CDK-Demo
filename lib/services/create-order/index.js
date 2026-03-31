const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand } = require('@aws-sdk/lib-dynamodb');
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');
const { randomUUID } = require('crypto');

const dynamoDbClient = new DynamoDBClient({});
const dynamoDbDocumentClient = DynamoDBDocumentClient.from(dynamoDbClient);
const sqsClient = new SQSClient({});

const TABLE_NAME = process.env.ORDERS_TABLE_NAME;
const QUEUE_URL = process.env.QUEUE_URL;

exports.handler = async (event) => {
  try {
    const body = JSON.parse(event.body || '{}');

    const order = {
      orderId: randomUUID(),
      userId: body.userId,
      symbol: body.symbol,
      side: body.side,
      quantity: body.quantity,
      price: body.price,
      status: 'PENDING',
      createdAt: new Date().toISOString()
    }

    await dynamoDbDocumentClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: order
      })
    );

    await sqsClient.send(
      new SendMessageCommand({
        QueueUrl: QUEUE_URL,
        MessageBody: JSON.stringify({ orderId: order.orderId })
      })
    );


    return {
      statusCode: 201,
      body: JSON.stringify({
        message: 'Order created successfully',
        order
      })
    }
  } catch (error) {
    console.error('create-order-fn', error);
    return {
      statusCode: 500,
      body: JSON.stringify({
        message: 'Internal server error'
      })
    }
  }
};